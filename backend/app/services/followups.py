"""Consent records and consent-gated follow-up scheduling."""
from uuid import UUID

from psycopg import Connection

from .. import db

STOP_STAGES = ("admission_confirmed", "lost")

DEFAULT_RULES = [
    (0, "Course information", "Hi {name}, thanks for your interest in {course} at {institute}. "
                              "Reply here if you have any questions about fees, batches or eligibility."),
    (1, "Check-in", "Hi {name}, do you need any more information about {course}? We're happy to help."),
    (3, "Counselling offer", "Hi {name}, would you like a free counselling session or demo class for {course}? "
                             "Reply YES and we'll share available slots."),
    (7, "Final follow-up", "Hi {name}, this is our last reminder about {course} at {institute}. "
                           "Reply anytime if you'd like to continue. Reply STOP to opt out."),
]


def install_default_rules(conn: Connection, institute_id: UUID) -> None:
    for day, name, body in DEFAULT_RULES:
        db.run("insert into followup_rules (institute_id, name, day_offset, channel, message_template) "
               "values (%s,%s,%s,'whatsapp',%s) on conflict do nothing", (institute_id, name, day, body), conn)


def stop_reason(lead: dict) -> str | None:
    """Why automation must not message this lead, or None if it may."""
    if lead["consent_status"] != "granted":
        return "no consent"
    if lead["stage"] in STOP_STAGES:
        return f"stage {lead['stage']}"
    if lead["automation_paused"]:
        return "paused by counsellor"
    if lead.get("is_minor") and not lead.get("guardian_consent"):
        return "minor without guardian consent"
    return None


def schedule_for_lead(conn: Connection, institute_id: UUID, lead_id: UUID) -> int:
    lead = db.one("select * from leads where id = %s and institute_id = %s", (lead_id, institute_id), conn)
    if not lead or stop_reason(lead):
        return 0
    inst = db.one("select ai_settings from institutes where id = %s", (institute_id,), conn)
    max_n = int((inst["ai_settings"] or {}).get("max_followups") or 4)
    return db.run(
        """
        insert into followup_jobs (institute_id, lead_id, rule_id, scheduled_at)
        select %(inst)s, %(lead)s, r.id,
               greatest(now() + interval '2 minutes', %(created)s + make_interval(days => r.day_offset))
        from (select * from followup_rules where institute_id = %(inst)s and is_active
              order by day_offset limit %(max)s) r
        on conflict (lead_id, rule_id) do nothing
        """,
        {"inst": institute_id, "lead": lead_id, "created": lead["created_at"], "max": max_n}, conn,
    )


def cancel_pending(conn: Connection, lead_id: UUID, reason: str) -> int:
    return db.run("update followup_jobs set status = 'cancelled', last_error = %s "
                  "where lead_id = %s and status = 'pending'", (reason, lead_id), conn)


def record_consent(conn: Connection, institute_id: UUID, lead_id: UUID, channel: str, action: str,
                   source: str, evidence: str | None = None) -> None:
    db.run("insert into consent_records (institute_id, lead_id, channel, action, source, evidence) "
           "values (%s,%s,%s,%s,%s,%s)", (institute_id, lead_id, channel, action, source, evidence), conn)
    status = "granted" if action == "opt_in" else "withdrawn"
    db.run("update leads set consent_status = %s where id = %s and institute_id = %s",
           (status, lead_id, institute_id), conn)
    if action == "opt_out":
        cancel_pending(conn, lead_id, "opted out")
    else:
        schedule_for_lead(conn, institute_id, lead_id)


def render(template: str, *, name: str | None, course: str | None, institute: str) -> str:
    return (template.replace("{name}", name or "there").replace("{course}", course or "our courses")
            .replace("{institute}", institute))
