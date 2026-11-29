"""Official Meta WhatsApp Cloud API: sending, webhook processing, 24h window rules."""
import logging
import time
from datetime import datetime, timedelta, timezone
from uuid import UUID

import httpx
from psycopg import Connection

from .. import db
from ..config import get_settings
from ..plans import has_feature
from ..security import decrypt, normalize_phone, redact
from . import activity

log = logging.getLogger("admitflow")

SERVICE_WINDOW = timedelta(hours=24)


class WhatsAppError(Exception):
    pass


def integration(conn: Connection | None, institute_id: UUID) -> dict | None:
    row = db.one("select * from institute_integrations where institute_id = %s and provider = 'whatsapp' "
                 "and status = 'connected'", (institute_id,), conn)
    if not row or not row["secret_encrypted"]:
        return None
    return {**row["config"], "token": decrypt(row["secret_encrypted"])}


def in_service_window(last_inbound_at: datetime | None) -> bool:
    return bool(last_inbound_at and datetime.now(timezone.utc) - last_inbound_at < SERVICE_WINDOW)


def _post(phone_number_id: str, token: str, payload: dict) -> str:
    s = get_settings()
    url = f"{s.wa_api_base}/{s.wa_graph_version}/{phone_number_id}/messages"
    last = None
    for attempt in range(3):  # retry transient failures with backoff
        try:
            r = httpx.post(url, json={"messaging_product": "whatsapp", **payload},
                           headers={"Authorization": f"Bearer {token}"}, timeout=15)
            if r.status_code == 429 or r.status_code >= 500:
                last = f"HTTP {r.status_code}"
                time.sleep(0.5 * 2 ** attempt)
                continue
            if r.status_code >= 400:
                err = r.json().get("error", {}) if r.headers.get("content-type", "").startswith("application/json") else {}
                raise WhatsAppError(f"{err.get('code', r.status_code)}: {err.get('message', 'request rejected')}")
            return r.json()["messages"][0]["id"]
        except httpx.HTTPError as e:
            last = type(e).__name__
            time.sleep(0.5 * 2 ** attempt)
    raise WhatsAppError(f"WhatsApp API unavailable ({last})")


def _check_plan(conn: Connection | None, institute_id: UUID) -> None:
    sub = db.one("select plan, status from subscriptions where institute_id = %s", (institute_id,), conn)
    if not sub or not has_feature(sub["plan"], "whatsapp") or sub["status"] in ("suspended", "cancelled"):
        raise WhatsAppError("WhatsApp is not included in the current plan")


def send_text(conn: Connection | None, institute_id: UUID, to_phone: str, body: str) -> str:
    _check_plan(conn, institute_id)
    integ = integration(conn, institute_id)
    if not integ:
        raise WhatsAppError("WhatsApp is not connected for this institute")
    wamid = _post(integ["phone_number_id"], integ["token"],
                  {"to": to_phone.lstrip("+"), "type": "text", "text": {"preview_url": False, "body": body[:4096]}})
    activity.log_usage(conn, institute_id=institute_id, kind="wa_outbound", provider="whatsapp")
    return wamid


def send_template(conn: Connection | None, institute_id: UUID, to_phone: str, template: str,
                  params: list[str], lang_code: str = "en") -> str:
    """Approved template — required to message outside the 24h customer-service window."""
    _check_plan(conn, institute_id)
    integ = integration(conn, institute_id)
    if not integ:
        raise WhatsAppError("WhatsApp is not connected for this institute")
    components = [{"type": "body", "parameters": [{"type": "text", "text": p[:500]} for p in params]}] if params else []
    wamid = _post(integ["phone_number_id"], integ["token"],
                  {"to": to_phone.lstrip("+"), "type": "template",
                   "template": {"name": template, "language": {"code": lang_code}, "components": components}})
    # template conversations are billed by Meta; approximate INR cost for monitoring
    activity.log_usage(conn, institute_id=institute_id, kind="wa_outbound", provider="whatsapp", model=template,
                       cost_inr=0.80)
    return wamid


def deliver_reply(conn: Connection | None, institute_id: UUID, message_id: UUID, to_phone: str, body: str) -> None:
    """Send a stored outbound message and record wamid / failure on it."""
    try:
        wamid = send_text(conn, institute_id, to_phone, body)
        db.run("update messages set provider_message_id = %s, status = 'sent' where id = %s", (wamid, message_id), conn)
    except WhatsAppError as e:
        log.warning("WA send failed for institute %s: %s", institute_id, e)
        db.run("update messages set status = 'failed', error = %s where id = %s", (str(e)[:300], message_id), conn)


# ---------------------------------------------------------------- webhook processing

STATUS_ORDER = {"queued": 0, "sent": 1, "delivered": 2, "read": 3, "failed": 4}


def process_event(event_id: UUID) -> None:
    """Process one stored webhook_events row. Idempotent: inbound messages dedupe on wamid."""
    from ..ai import engine  # local import avoids a cycle

    with db.tx() as conn:
        ev = db.one("select * from webhook_events where id = %s for update skip locked", (event_id,), conn)
        if not ev or ev["status"] == "processed":
            return
        db.run("update webhook_events set attempts = attempts + 1 where id = %s", (event_id,), conn)
    try:
        for entry in ev["payload"].get("entry", []):
            for change in entry.get("changes", []):
                _process_change(change.get("value") or {}, engine)
        db.run("update webhook_events set status = 'processed', processed_at = now(), error = null where id = %s",
               (event_id,))
    except Exception as e:
        log.exception("webhook %s failed", event_id)
        db.run("update webhook_events set status = 'failed', error = %s where id = %s",
               (redact(str(e))[:500], event_id))


def _process_change(value: dict, engine) -> None:
    phone_number_id = (value.get("metadata") or {}).get("phone_number_id")
    integ = db.one("select institute_id from institute_integrations where provider = 'whatsapp' "
                   "and config->>'phone_number_id' = %s", (phone_number_id,))
    if not integ:
        log.info("webhook for unknown phone_number_id ignored")
        return
    institute_id = integ["institute_id"]

    for st in value.get("statuses", []):
        new = st.get("status")
        if new not in STATUS_ORDER:
            continue
        err = (st.get("errors") or [{}])[0].get("title") if new == "failed" else None
        # only move status forward (webhooks can arrive out of order)
        db.run("""update messages set status = %s, error = coalesce(%s, error)
                  where provider_message_id = %s and institute_id = %s
                    and (case status when 'queued' then 0 when 'sent' then 1 when 'delivered' then 2
                         when 'read' then 3 when 'failed' then 4 else 0 end) < %s""",
               (new, err, st.get("id"), institute_id, STATUS_ORDER[new]))

    names = {c.get("wa_id"): (c.get("profile") or {}).get("name") for c in value.get("contacts", [])}
    for msg in value.get("messages", []):
        wa_id = msg.get("from")
        phone = normalize_phone("+" + wa_id) if wa_id else None
        if not phone:
            continue
        if msg.get("type") == "text":
            text = msg["text"]["body"]
        elif msg.get("type") == "button":
            text = msg["button"].get("text", "")
        elif msg.get("type") == "interactive":
            i = msg["interactive"]
            text = (i.get("button_reply") or i.get("list_reply") or {}).get("title", "")
        else:
            text = f"[{msg.get('type', 'unsupported')} message received — please reply manually]"
        with db.tx() as conn:
            lead = db.one(
                """insert into leads (institute_id, phone, name, source, last_interaction_at)
                   values (%s, %s, %s, 'whatsapp', now())
                   on conflict (institute_id, phone) where phone is not null
                     do update set last_interaction_at = now(), name = coalesce(leads.name, excluded.name)
                   returning id, (xmax = 0) as created""",
                (institute_id, phone, names.get(wa_id)), conn)
            if lead["created"]:
                activity.notify(conn, institute_id=institute_id, kind="lead", title="New WhatsApp enquiry",
                                body=names.get(wa_id) or "New student", link=f"/app/leads/{lead['id']}")
        result = engine.handle_inbound(institute_id, "whatsapp", wa_id, text, lead_id=lead["id"],
                                       provider_message_id=msg.get("id"))
        if result.reply and result.reply_message_id:
            deliver_reply(None, institute_id, result.reply_message_id, phone, result.reply)
