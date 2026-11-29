"""Audit logs, in-app notifications, usage metering and transactional email."""
import ipaddress
import logging
from uuid import UUID

import httpx
from psycopg import Connection

from .. import db
from ..config import get_settings

log = logging.getLogger("admitflow")


def _valid_ip(ip: str | None) -> str | None:
    try:
        return str(ipaddress.ip_address(ip)) if ip else None
    except ValueError:  # spoofed / malformed X-Forwarded-For
        return None


def audit(conn: Connection | None, *, action: str, entity_type: str, entity_id: UUID | None = None,
          institute_id: UUID | None = None, actor_id: UUID | None = None, metadata: dict | None = None,
          ip: str | None = None) -> None:
    db.run(
        "insert into audit_logs (institute_id, actor_id, action, entity_type, entity_id, metadata, ip) "
        "values (%s, %s, %s, %s, %s, %s, %s)",
        (institute_id, actor_id, action, entity_type, entity_id, db.Jsonb(metadata or {}),
         _valid_ip(ip)),
        conn,
    )


def notify(conn: Connection | None, *, institute_id: UUID, kind: str, title: str, body: str = "",
           link: str | None = None, user_id: UUID | None = None) -> None:
    db.run(
        "insert into notifications (institute_id, user_id, kind, title, body, link) values (%s,%s,%s,%s,%s,%s)",
        (institute_id, user_id, kind, title, body[:500], link), conn,
    )


# Rough INR per 1M tokens for cost monitoring (update when provider pricing changes).
TOKEN_COST_INR = {
    "gemini-2.5-flash-lite": (8.5, 34.0),
    "gemini-2.5-flash": (26.0, 212.0),
    "gpt-4o-mini": (13.0, 51.0),
    "gpt-4.1-mini": (34.0, 136.0),
}


def log_usage(conn: Connection | None, *, institute_id: UUID | None, kind: str, provider: str | None = None,
              model: str | None = None, input_tokens: int = 0, output_tokens: int = 0,
              conversation_id: UUID | None = None, cost_inr: float | None = None) -> None:
    if cost_inr is None:
        rate_in, rate_out = TOKEN_COST_INR.get(model or "", (0.0, 0.0))
        cost_inr = (input_tokens * rate_in + output_tokens * rate_out) / 1_000_000
    db.run(
        "insert into usage_logs (institute_id, kind, provider, model, input_tokens, output_tokens, cost_inr, conversation_id) "
        "values (%s,%s,%s,%s,%s,%s,%s,%s)",
        (institute_id, kind, provider, model, input_tokens, output_tokens, cost_inr, conversation_id), conn,
    )


def monthly_usage(institute_id: UUID, kind: str, conn: Connection | None = None) -> int:
    row = db.one(
        "select count(*) as n from usage_logs where institute_id = %s and kind = %s "
        "and created_at >= date_trunc('month', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata'",
        (institute_id, kind), conn,
    )
    return row["n"]


def send_email(to: str, subject: str, html: str) -> bool:
    """Best-effort email via Resend. Returns False (and logs) when not configured or failing."""
    s = get_settings()
    if not s.resend_api_key:
        log.info("email skipped (RESEND_API_KEY not set): %s", subject)
        return False
    try:
        r = httpx.post("https://api.resend.com/emails", timeout=10,
                       headers={"Authorization": f"Bearer {s.resend_api_key}"},
                       json={"from": s.email_from, "to": [to], "subject": subject, "html": html})
        r.raise_for_status()
        return True
    except httpx.HTTPError as e:
        log.warning("email failed: %s", e)
        return False
