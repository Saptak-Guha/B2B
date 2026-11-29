"""Unauthenticated endpoints: website widget, WhatsApp webhook, landing-page demo requests.

Abuse protection: per-IP and per-key rate limits, origin allow-list for the widget,
signed session tokens binding a browser to its own conversation, size limits.
"""
import hashlib
import json
import logging
import re
from datetime import datetime
from typing import Literal
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import APIRouter, BackgroundTasks, HTTPException, Query, Request, Response
from fastapi.responses import PlainTextResponse
from pydantic import BaseModel, EmailStr, Field

from .. import db
from ..ai import engine
from ..config import get_settings
from ..security import (client_ip, limiter, normalize_phone, origin_allowed, sign_token,
                        verify_meta_signature, verify_token)
from ..services import activity, booking, followups, whatsapp

log = logging.getLogger("admitflow")
router = APIRouter(tags=["public"])


# ---------------------------------------------------------------- widget
def _widget_institute(key: str, request: Request) -> dict:
    if not re.fullmatch(r"pk_[0-9a-f]{36}", key):
        raise HTTPException(404, "Unknown widget")
    limiter.enforce(f"widget-ip:{client_ip(request)}", 60, 60)
    inst = db.one("select id, name, status, allowed_domains, widget_branding, languages, timezone "
                  "from institutes where widget_key = %s", (key,))
    if not inst:
        raise HTTPException(404, "Unknown widget")
    app_host = re.sub(r"^https?://", "", get_settings().app_base_url).split("/")[0].split(":")[0]
    if not origin_allowed(request.headers.get("origin"), [*inst["allowed_domains"], app_host]):
        raise HTTPException(403, "This website is not allowed to use this chat widget")
    if inst["status"] in ("suspended", "cancelled"):
        raise HTTPException(403, "Chat is temporarily unavailable")
    return inst


def _session(inst: dict, token: str | None) -> dict:
    conv_id = verify_token(token)
    if not conv_id:
        raise HTTPException(401, "Invalid chat session")
    conv = db.one("select * from conversations where id = %s and institute_id = %s and channel = 'website'",
                  (conv_id, inst["id"]))
    if not conv:
        raise HTTPException(401, "Invalid chat session")
    return conv


@router.get("/public/widget/{key}/config")
def widget_config(key: str, request: Request):
    inst = _widget_institute(key, request)
    courses = db.all_("select id, name from courses where institute_id = %s and is_active order by name limit 50",
                      (inst["id"],))
    return {"institute_name": inst["name"], "branding": inst["widget_branding"], "languages": inst["languages"],
            "courses": courses}


class SessionIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    phone: str = Field(min_length=8, max_length=20)
    email: EmailStr | None = None
    course_id: UUID | None = None
    consent: bool = False      # explicit opt-in checkbox for follow-ups
    is_minor: bool | None = None
    visitor_id: str = Field(pattern=r"^[A-Za-z0-9_-]{8,64}$")


@router.post("/public/widget/{key}/session")
def widget_session(key: str, body: SessionIn, request: Request):
    inst = _widget_institute(key, request)
    limiter.enforce(f"widget-session:{client_ip(request)}", 10, 3600)
    phone = normalize_phone(body.phone)
    if not phone:
        raise HTTPException(422, "Please enter a valid mobile number")
    with db.tx() as conn:
        course_id = body.course_id if body.course_id and db.one(
            "select 1 as x from courses where id = %s and institute_id = %s", (body.course_id, inst["id"]), conn) else None
        lead = db.one("""
            insert into leads (institute_id, name, phone, email, interested_course_id, source, is_minor, last_interaction_at)
            values (%s,%s,%s,%s,%s,'website',%s, now())
            on conflict (institute_id, phone) where phone is not null do update
              set name = coalesce(leads.name, excluded.name), email = coalesce(leads.email, excluded.email),
                  interested_course_id = coalesce(leads.interested_course_id, excluded.interested_course_id),
                  is_minor = coalesce(excluded.is_minor, leads.is_minor), last_interaction_at = now()
            returning *, (xmax = 0) as created""",
            (inst["id"], body.name.strip(), phone, body.email, course_id, body.is_minor), conn)
        conv = engine.get_or_create_conversation(conn, inst["id"], "website", body.visitor_id, lead["id"])
        if conv["lead_id"] != lead["id"]:  # same browser, different student: start a fresh conversation
            conv = engine.get_or_create_conversation(conn, inst["id"], "website",
                                                     f"{body.visitor_id}:{str(lead['id'])[:8]}", lead["id"])
        if body.consent and lead["consent_status"] != "granted":
            followups.record_consent(conn, inst["id"], lead["id"], "website", "opt_in", "widget_checkbox",
                                     f"ip={client_ip(request)}")
        if lead["created"]:
            activity.notify(conn, institute_id=inst["id"], kind="lead", title="New website enquiry",
                            body=body.name, link=f"/app/leads/{lead['id']}")
    return {"session_token": sign_token(str(conv["id"])), "greeting": inst["widget_branding"].get("greeting")}


class ChatIn(BaseModel):
    session_token: str = Field(max_length=200)
    text: str = Field(min_length=1, max_length=1000)


@router.post("/public/widget/{key}/messages")
def widget_message(key: str, body: ChatIn, request: Request):
    inst = _widget_institute(key, request)
    conv = _session(inst, body.session_token)
    limiter.enforce(f"widget-conv:{conv['id']}", 20, 300)
    activity.log_usage(None, institute_id=inst["id"], kind="widget_message", conversation_id=conv["id"])
    r = engine.handle_inbound(inst["id"], "website", conv["external_id"], body.text, lead_id=conv["lead_id"])
    return {"reply": r.reply, "sender": r.sender, "offer_booking": r.offer_booking, "handed_over": r.handed_over}


@router.get("/public/widget/{key}/messages")
def widget_poll(key: str, request: Request, session_token: str = Query(max_length=200),
                after: datetime | None = None):
    inst = _widget_institute(key, request)
    conv = _session(inst, session_token)
    msgs = db.all_("select id, direction, sender, body, created_at from messages where conversation_id = %s "
                   "and (%s::timestamptz is null or created_at > %s) order by created_at limit 100",
                   (conv["id"], after, after))
    return {"messages": msgs, "handler": conv["handler"]}


@router.get("/public/widget/{key}/slots")
def widget_slots(key: str, request: Request, kind: Literal["demo", "counselling"] | None = None,
                 course_id: UUID | None = None):
    inst = _widget_institute(key, request)
    with db.tx() as conn:
        slots = booking.available_slots(conn, inst["id"], kind, course_id, limit=20)
    return [{"id": s["id"], "kind": s["kind"], "starts_at": s["starts_at"], "ends_at": s["ends_at"],
             "remaining": s["remaining"]} for s in slots]


class WidgetBookIn(BaseModel):
    session_token: str = Field(max_length=200)
    slot_id: UUID


@router.post("/public/widget/{key}/book")
def widget_book(key: str, body: WidgetBookIn, request: Request):
    inst = _widget_institute(key, request)
    conv = _session(inst, body.session_token)
    limiter.enforce(f"widget-book:{conv['id']}", 5, 3600)
    if not conv["lead_id"]:
        raise HTTPException(422, "Please share your details first")
    try:
        with db.tx() as conn:
            appt = booking.book(conn, inst["id"], body.slot_id, conv["lead_id"], "widget")
            when = appt["starts_at"].astimezone(ZoneInfo(inst["timezone"]))
            msg = f"✅ Booking confirmed: {appt['kind']} on {when:%a %d %b, %I:%M %p}."
            engine.store_outbound(conn, conv, msg, "system", metadata={"event": "booking", "appointment_id": str(appt["id"])})
    except booking.BookingError as e:
        raise HTTPException(409, {"code": e.code, "message": e.message}) from None
    return {"confirmed": True, "message": msg, "starts_at": appt["starts_at"],
            "calendar_link": booking.google_calendar_link(f"{appt['kind'].title()} at {inst['name']}",
                                                          appt["starts_at"], appt["ends_at"])}


class TokenIn(BaseModel):
    session_token: str = Field(max_length=200)


@router.post("/public/widget/{key}/opt-out")
def widget_opt_out(key: str, body: TokenIn, request: Request):
    inst = _widget_institute(key, request)
    conv = _session(inst, body.session_token)
    if conv["lead_id"]:
        with db.tx() as conn:
            followups.record_consent(conn, inst["id"], conv["lead_id"], "website", "opt_out", "widget_button")
    return {"ok": True}


@router.post("/public/widget/{key}/human")
def widget_human(key: str, body: TokenIn, request: Request):
    inst = _widget_institute(key, request)
    conv = _session(inst, body.session_token)
    r = engine.handle_inbound(inst["id"], "website", conv["external_id"], "I want to talk to a human counsellor",
                              lead_id=conv["lead_id"])
    return {"reply": r.reply, "handed_over": True}


# ---------------------------------------------------------------- WhatsApp webhook
@router.get("/webhooks/whatsapp", response_class=PlainTextResponse)
def whatsapp_verify(request: Request):
    q = request.query_params
    token = get_settings().wa_verify_token
    if q.get("hub.mode") == "subscribe" and token and q.get("hub.verify_token") == token:
        return q.get("hub.challenge", "")
    raise HTTPException(403, "Verification failed")


@router.post("/webhooks/whatsapp")
async def whatsapp_webhook(request: Request, background: BackgroundTasks):
    raw = await request.body()
    if len(raw) > 1_000_000:
        raise HTTPException(413, "Payload too large")
    if not verify_meta_signature(raw, request.headers.get("x-hub-signature-256")):
        raise HTTPException(401, "Invalid signature")
    try:
        payload = json.loads(raw)
    except json.JSONDecodeError:
        raise HTTPException(400, "Invalid JSON") from None
    event_id = hashlib.sha256(raw).hexdigest()  # Meta retries send identical bodies → idempotent
    row = db.one("insert into webhook_events (provider, event_id, payload) values ('whatsapp', %s, %s) "
                 "on conflict (provider, event_id) do nothing returning id", (event_id, db.Jsonb(payload)))
    if row:
        background.add_task(whatsapp.process_event, row["id"])
    return Response(status_code=200)  # always ack fast; processing/retries happen asynchronously


# ---------------------------------------------------------------- landing page
class DemoRequestIn(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    institute_name: str = Field(min_length=2, max_length=160)
    phone: str = Field(min_length=8, max_length=20)
    email: EmailStr | None = None
    city: str | None = Field(None, max_length=80)
    message: str | None = Field(None, max_length=1000)
    website: str | None = Field(None, max_length=200)  # honeypot: real users never fill this


@router.post("/public/demo-requests", status_code=201)
def demo_request(body: DemoRequestIn, request: Request):
    limiter.enforce(f"demo-req:{client_ip(request)}", 5, 3600)
    if body.website:  # bot
        return {"ok": True}
    phone = normalize_phone(body.phone)
    if not phone:
        raise HTTPException(422, "Please enter a valid phone number")
    db.run("insert into demo_requests (name, institute_name, phone, email, city, message) values (%s,%s,%s,%s,%s,%s)",
           (body.name, body.institute_name, phone, body.email, body.city, body.message))
    return {"ok": True}
