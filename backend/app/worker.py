"""Background jobs: follow-ups, appointment reminders, webhook retries, data retention.

Runs in a daemon thread inside the API process. Jobs claim rows with FOR UPDATE SKIP LOCKED,
so running several API instances is safe.
"""
import logging
import threading
import time
from zoneinfo import ZoneInfo

from . import db
from .config import get_settings
from .services import activity, followups, whatsapp

log = logging.getLogger("admitflow.worker")
MAX_ATTEMPTS = 3


def run_followups(batch: int = 50) -> int:
    done = 0
    with db.tx() as conn:
        jobs = db.all_(
            """
            select j.id, j.attempts, j.institute_id, r.channel, r.message_template, r.wa_template_name,
                   l.id as lead_id, l.name, l.phone, l.email, l.consent_status, l.stage, l.automation_paused,
                   l.is_minor, l.guardian_consent, coalesce(c.name, l.interested_course_text) as course,
                   i.name as institute_name, i.status as institute_status, cv.last_inbound_at, cv.id as conv_id
            from followup_jobs j
            join followup_rules r on r.id = j.rule_id and r.is_active
            join leads l on l.id = j.lead_id
            join institutes i on i.id = j.institute_id
            left join courses c on c.id = l.interested_course_id
            left join conversations cv on cv.lead_id = l.id and cv.channel = 'whatsapp'
            where j.status = 'pending' and j.scheduled_at <= now()
            order by j.scheduled_at
            limit %s
            for update of j skip locked
            """, (batch,), conn)
        for j in jobs:
            reason = followups.stop_reason(j) or (
                "institute inactive" if j["institute_status"] in ("suspended", "cancelled") else None)
            if reason:
                db.run("update followup_jobs set status = 'skipped', last_error = %s where id = %s", (reason, j["id"]), conn)
                continue
            body = followups.render(j["message_template"], name=j["name"], course=j["course"],
                                    institute=j["institute_name"])
            try:
                if j["channel"] == "whatsapp":
                    if not j["phone"]:
                        raise whatsapp.WhatsAppError("lead has no phone")
                    if whatsapp.in_service_window(j["last_inbound_at"]):
                        whatsapp.send_text(conn, j["institute_id"], j["phone"], body)
                    elif j["wa_template_name"]:
                        whatsapp.send_template(conn, j["institute_id"], j["phone"], j["wa_template_name"],
                                               [j["name"] or "there", j["course"] or "our courses"])
                    else:
                        db.run("update followup_jobs set status = 'skipped', last_error = %s where id = %s",
                               ("outside 24h window and no approved template", j["id"]), conn)
                        continue
                elif j["channel"] == "email":
                    if not j["email"] or not activity.send_email(j["email"], f"{j['institute_name']}", f"<p>{body}</p>"):
                        raise RuntimeError("email not sent")
                if j["conv_id"]:
                    db.run("insert into messages (institute_id, conversation_id, direction, sender, body, metadata) "
                           "values (%s,%s,'outbound','system',%s,%s)",
                           (j["institute_id"], j["conv_id"], body, db.Jsonb({"followup_job": str(j["id"])})), conn)
                db.run("update followup_jobs set status = 'sent', sent_at = now(), attempts = attempts + 1 "
                       "where id = %s", (j["id"],), conn)
                db.run("update leads set next_followup_at = (select min(scheduled_at) from followup_jobs "
                       "where lead_id = %s and status = 'pending' and id <> %s) where id = %s",
                       (j["lead_id"], j["id"], j["lead_id"]), conn)
                done += 1
            except Exception as e:
                failed = j["attempts"] + 1 >= MAX_ATTEMPTS
                db.run("update followup_jobs set attempts = attempts + 1, last_error = %s, status = %s, "
                       "scheduled_at = now() + make_interval(mins => 30 * (attempts + 1)) where id = %s",
                       (str(e)[:300], "failed" if failed else "pending", j["id"]), conn)
    return done


def run_reminders() -> int:
    """Remind students ~24h before their appointment (in-window text or in-app notification)."""
    sent = 0
    with db.tx() as conn:
        rows = db.all_(
            """
            select a.id, a.institute_id, a.kind, s.starts_at, l.name, l.phone, cv.last_inbound_at
            from appointments a
            join availability_slots s on s.id = a.slot_id
            join leads l on l.id = a.lead_id
            left join conversations cv on cv.lead_id = l.id and cv.channel = 'whatsapp'
            where a.status = 'booked' and a.reminder_sent_at is null
              and s.starts_at between now() and now() + interval '24 hours'
            limit 50
            for update of a skip locked
            """, conn=conn)
        for r in rows:
            when = r["starts_at"].astimezone(ZoneInfo("Asia/Kolkata"))
            text = f"Reminder: your {r['kind']} session is on {when:%d %b at %I:%M %p}. Reply here to reschedule."
            if r["phone"] and whatsapp.in_service_window(r["last_inbound_at"]):
                try:
                    whatsapp.send_text(conn, r["institute_id"], r["phone"], text)
                except whatsapp.WhatsAppError as e:
                    log.info("reminder not sent via WA: %s", e)
            activity.notify(conn, institute_id=r["institute_id"], kind="reminder",
                            title=f"Upcoming {r['kind']}: {r['name'] or 'student'}",
                            body=f"{when:%d %b %I:%M %p}", link="/app/appointments")
            db.run("update appointments set reminder_sent_at = now() where id = %s", (r["id"],), conn)
            sent += 1
    return sent


def retry_webhooks() -> int:
    rows = db.all_("select id from webhook_events where status in ('received','failed') and attempts < 5 "
                   "and created_at < now() - interval '2 minutes' order by created_at limit 20")
    for r in rows:
        whatsapp.process_event(r["id"])
    return len(rows)


def apply_retention() -> int:
    """Delete conversation content older than each institute's retention window."""
    return db.run("""delete from messages m using institutes i
                     where m.institute_id = i.id and m.created_at < now() - make_interval(days => i.data_retention_days)""")


def _loop(stop: threading.Event) -> None:
    interval = get_settings().worker_interval_seconds
    last_retention = 0.0
    while not stop.is_set():
        for job in (run_followups, run_reminders, retry_webhooks):
            try:
                job()
            except Exception:
                log.exception("worker job %s failed", job.__name__)
        if time.time() - last_retention > 3600:
            try:
                apply_retention()
                last_retention = time.time()
            except Exception:
                log.exception("retention failed")
        stop.wait(interval)


def start() -> threading.Event:
    stop = threading.Event()
    threading.Thread(target=_loop, args=(stop,), daemon=True, name="admitflow-worker").start()
    return stop
