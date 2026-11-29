"""Conversation engine shared by the website widget and WhatsApp.

Deterministic rules run first (duplicates, opt-out/in, human takeover, quotas); the LLM is
only called when a free-text answer is actually needed. The DB transaction is NOT held open
during the LLM call.
"""
import json
import logging
import re
from dataclasses import dataclass, field
from uuid import UUID

from email_validator import EmailNotValidError, validate_email
from psycopg import Connection

from .. import db
from ..config import get_settings
from ..services import activity, followups
from . import language, providers, retrieval
from .prompt import build_system_prompt

log = logging.getLogger("admitflow")

MAX_INBOUND_CHARS = 2000
LOW_CONFIDENCE = 0.4


@dataclass
class EngineResult:
    conversation_id: UUID
    lead_id: UUID | None
    reply: str | None              # None = no automatic reply (human handling / duplicate)
    sender: str = "ai"             # ai | system
    offer_booking: bool = False
    handed_over: bool = False
    duplicate: bool = False
    reply_message_id: UUID | None = None
    meta: dict = field(default_factory=dict)


def get_or_create_conversation(conn: Connection, institute_id: UUID, channel: str, external_id: str,
                               lead_id: UUID | None = None) -> dict:
    return db.one(
        """
        insert into conversations (institute_id, channel, external_id, lead_id)
        values (%s, %s, %s, %s)
        on conflict (institute_id, channel, external_id)
          do update set lead_id = coalesce(conversations.lead_id, excluded.lead_id), status = 'open'
        returning *
        """,
        (institute_id, channel, external_id, lead_id), conn,
    )


def _store(conn, conv: dict, *, direction: str, sender: str, body: str, provider_message_id: str | None = None,
           status: str = "sent", metadata: dict | None = None, sender_user_id: UUID | None = None) -> dict | None:
    return db.one(
        """
        insert into messages (institute_id, conversation_id, direction, sender, body, provider_message_id,
                              status, metadata, sender_user_id)
        values (%s,%s,%s,%s,%s,%s,%s,%s,%s)
        on conflict (provider_message_id) do nothing
        returning id, created_at
        """,
        (conv["institute_id"], conv["id"], direction, sender, body, provider_message_id, status,
         db.Jsonb(metadata or {}), sender_user_id), conn,
    )


def store_outbound(conn, conv: dict, body: str, sender: str, **kw) -> dict:
    row = _store(conn, conv, direction="outbound", sender=sender, body=body, **kw)
    db.run("update conversations set last_message_at = now() where id = %s", (conv["id"],), conn)
    return row


def _notify_human_needed(conn, conv: dict, reason: str) -> None:
    activity.notify(conn, institute_id=conv["institute_id"], user_id=conv.get("assigned_to"),
                    kind="handover", title="Student needs a counsellor",
                    body=reason, link=f"/app/conversations?id={conv['id']}")


def _parse(text: str) -> dict:
    m = re.search(r"\{.*\}", text, re.S)
    if not m:
        raise ValueError("no JSON object in model output")
    data = json.loads(m.group(0))
    reply = str(data.get("reply") or "").strip()
    if not reply:
        raise ValueError("empty reply")
    lang = data.get("language") if data.get("language") in language.LANGUAGES else None
    action = data.get("action") if data.get("action") in ("none", "offer_booking", "handover") else "none"
    try:
        confidence = max(0.0, min(1.0, float(data.get("confidence", 0.5))))
    except (TypeError, ValueError):
        confidence = 0.5
    lead = data.get("lead") if isinstance(data.get("lead"), dict) else {}
    return {"reply": reply[:1500], "language": lang, "action": action, "confidence": confidence,
            "intent": str(data.get("intent") or "other")[:40], "lead": lead}


def _apply_lead_updates(conn, institute_id: UUID, lead: dict | None, updates: dict, lang: str | None) -> None:
    """Whitelisted, validated lead enrichment from the model output. Never overwrites existing values."""
    if not lead:
        return
    sets, params = [], []
    name = (updates.get("name") or "").strip()
    if name and not lead.get("name") and 1 < len(name) <= 80:
        sets.append("name = %s"); params.append(name)
    email = (updates.get("email") or "").strip()
    if email and not lead.get("email"):
        try:
            sets.append("email = %s"); params.append(validate_email(email, check_deliverability=False).normalized)
        except EmailNotValidError:
            sets.pop()
    course = (updates.get("interested_course") or "").strip()[:160]
    if course and not lead.get("interested_course_id"):
        match = db.one("select id from courses where institute_id = %s and is_active and "
                       "(lower(name) = lower(%s) or similarity(name, %s) > 0.4) "
                       "order by similarity(name, %s) desc limit 1",
                       (institute_id, course, course, course), conn)
        if match:
            sets.append("interested_course_id = %s"); params.append(match["id"])
        sets.append("interested_course_text = coalesce(interested_course_text, %s)"); params.append(course)
    if lang and lang != lead.get("preferred_language"):
        sets.append("preferred_language = %s"); params.append(lang)
    if sets:
        db.run(f"update leads set {', '.join(sets)} where id = %s and institute_id = %s",
               (*params, lead["id"], institute_id), conn)


def handle_inbound(institute_id: UUID, channel: str, external_id: str, text: str, *,
                   lead_id: UUID | None = None, provider_message_id: str | None = None) -> EngineResult:
    text = (text or "").strip()[:MAX_INBOUND_CHARS]
    detected = language.detect_language(text)

    # ---- phase 1: persist inbound + deterministic rules
    with db.tx() as conn:
        inst = db.one("select i.*, s.plan, s.status as sub_status, s.monthly_ai_reply_limit "
                      "from institutes i left join subscriptions s on s.institute_id = i.id where i.id = %s",
                      (institute_id,), conn)
        conv = get_or_create_conversation(conn, institute_id, channel, external_id, lead_id)
        msg = _store(conn, conv, direction="inbound", sender="student", body=text,
                     provider_message_id=provider_message_id, status="received",
                     metadata={"detected_language": detected})
        if msg is None:
            return EngineResult(conv["id"], conv["lead_id"], None, duplicate=True)
        db.run("update conversations set last_message_at = now(), last_inbound_at = now(), language = %s "
               "where id = %s", (detected, conv["id"]), conn)
        lead = None
        if conv["lead_id"]:
            lead = db.one("update leads set last_interaction_at = now() where id = %s returning *",
                          (conv["lead_id"],), conn)
        lang = (lead or {}).get("preferred_language") if detected == "en" and lead else detected
        lang = lang or "en"

        def system_reply(body: str, **meta) -> EngineResult:
            row = store_outbound(conn, conv, body, "system", metadata=meta)
            return EngineResult(conv["id"], conv["lead_id"], body, sender="system", reply_message_id=row["id"],
                                meta=meta)

        if lead and language.is_opt_out(text):
            followups.record_consent(conn, institute_id, lead["id"], channel, "opt_out", "student_message", text[:200])
            return system_reply(language.OPT_OUT_REPLY[lang], event="opt_out")
        if lead and language.is_opt_in(text):
            followups.record_consent(conn, institute_id, lead["id"], channel, "opt_in", "student_message", text[:200])
            return system_reply("Thanks! You're subscribed to updates. Reply STOP anytime to unsubscribe.",
                                event="opt_in")

        if conv["handler"] == "human":
            _notify_human_needed(conn, conv, f"New message: {text[:120]}")
            return EngineResult(conv["id"], conv["lead_id"], None)

        if language.wants_human(text):
            db.run("update conversations set handler = 'human', needs_human = true where id = %s", (conv["id"],), conn)
            _notify_human_needed(conn, conv, f"Requested a human: {text[:120]}")
            r = system_reply(language.HANDOVER_REPLY[lang], event="handover")
            r.handed_over = True
            return r

        if inst["status"] in ("suspended", "cancelled") or (
                inst["monthly_ai_reply_limit"] is not None
                and activity.monthly_usage(institute_id, "ai_reply", conn) >= inst["monthly_ai_reply_limit"]):
            db.run("update conversations set needs_human = true where id = %s", (conv["id"],), conn)
            _notify_human_needed(conn, conv, "AI reply quota reached or account inactive — please reply manually.")
            r = system_reply(language.HANDOVER_REPLY[lang], event="quota")
            r.handed_over = True
            return r

        history = db.all_("select direction, sender, body from messages where conversation_id = %s "
                          "order by created_at desc limit %s", (conv["id"], get_settings().ai_history_messages), conn)
        catalogue = retrieval.course_catalogue(conn, institute_id)
        knowledge = retrieval.search_knowledge(conn, institute_id, text)

    # ---- phase 2: LLM call outside the transaction
    turns = [{"role": "user" if h["direction"] == "inbound" else "assistant", "content": h["body"]}
             for h in reversed(history)]
    system = build_system_prompt(institute=inst, catalogue=catalogue, knowledge=knowledge, lead=lead,
                                 detected_language=detected)
    model = (inst.get("ai_settings") or {}).get("model") or None
    parsed, result, error = None, None, None
    try:
        result = providers.generate(system, turns, model=model)
        parsed = _parse(result.text)
    except Exception as e:  # provider outage, bad JSON: degrade to human handover, never crash the chat
        error = type(e).__name__
        log.warning("AI reply failed for institute %s: %s", institute_id, error)

    # ---- phase 3: persist reply, enrich lead, meter usage
    with db.tx() as conn:
        if result:
            activity.log_usage(conn, institute_id=institute_id, kind="ai_reply", provider=result.provider,
                               model=result.model, input_tokens=result.input_tokens,
                               output_tokens=result.output_tokens, conversation_id=conv["id"])
        if parsed is None:
            db.run("update conversations set needs_human = true where id = %s", (conv["id"],), conn)
            _notify_human_needed(conn, conv, "AI could not answer — please reply manually.")
            row = store_outbound(conn, conv, language.FALLBACK_REPLY[lang], "system", metadata={"error": error})
            return EngineResult(conv["id"], conv["lead_id"], language.FALLBACK_REPLY[lang], sender="system",
                                handed_over=True, reply_message_id=row["id"])

        _apply_lead_updates(conn, institute_id, lead, parsed["lead"], parsed["language"])
        handover = parsed["action"] == "handover"
        low = parsed["confidence"] < LOW_CONFIDENCE
        if handover or low:
            db.run("update conversations set needs_human = true, handler = %s where id = %s",
                   ("human" if handover else "ai", conv["id"]), conn)
            _notify_human_needed(conn, conv, ("Handover requested" if handover else "Low-confidence AI answer")
                                 + f": {text[:120]}")
        row = store_outbound(conn, conv, parsed["reply"], "ai",
                             metadata={"intent": parsed["intent"], "confidence": parsed["confidence"],
                                       "action": parsed["action"]})
        if lead and lead.get("first_response_seconds") is None:
            db.run("update leads set first_response_seconds = greatest(0, extract(epoch from now() - created_at))::int "
                   "where id = %s", (lead["id"],), conn)
        return EngineResult(conv["id"], conv["lead_id"], parsed["reply"], sender="ai",
                            offer_booking=parsed["action"] == "offer_booking", handed_over=handover,
                            reply_message_id=row["id"], meta={"intent": parsed["intent"]})
