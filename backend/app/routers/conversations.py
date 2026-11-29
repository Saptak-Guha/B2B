"""Inbox: conversation list, history, human takeover and counsellor replies."""
from datetime import datetime
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field

from .. import db
from ..ai import engine
from ..auth import Member, any_member
from ..services import activity, whatsapp

router = APIRouter(tags=["conversations"])

VISIBLE = "(%(role)s = 'owner' or c.assigned_to is null or c.assigned_to = %(uid)s)"


def visible_conversation(conn, m: Member, conv_id: UUID, lock: bool = False) -> dict:
    row = db.one(f"select c.* from conversations c where c.id = %(id)s and c.institute_id = %(inst)s and {VISIBLE}"
                 + (" for update" if lock else ""),
                 {"id": conv_id, "inst": m.institute_id, "role": m.role, "uid": m.user.id}, conn)
    if not row:
        raise HTTPException(404, "Conversation not found")
    return row


@router.get("/institutes/{institute_id}/conversations")
def list_conversations(m: Member = Depends(any_member), needs_human: bool | None = None,
                       handler: Literal["ai", "human"] | None = None,
                       channel: Literal["website", "whatsapp"] | None = None,
                       q: str | None = Query(None, max_length=100), limit: int = Query(50, ge=1, le=200)):
    return db.all_(f"""
        select c.*, l.name as lead_name, l.phone as lead_phone, l.stage as lead_stage,
               (select body from messages where conversation_id = c.id order by created_at desc limit 1) as last_message,
               (select count(*) from messages where conversation_id = c.id) as message_count
        from conversations c left join leads l on l.id = c.lead_id
        where c.institute_id = %(inst)s and {VISIBLE}
          and (%(nh)s::boolean is null or c.needs_human = %(nh)s)
          and (%(handler)s::text is null or c.handler = %(handler)s)
          and (%(channel)s::text is null or c.channel = %(channel)s)
          and (%(q)s::text is null or l.name ilike %(q)s or l.phone ilike %(q)s)
        order by c.needs_human desc, c.last_message_at desc limit %(lim)s""",
        {"inst": m.institute_id, "role": m.role, "uid": m.user.id, "nh": needs_human, "handler": handler,
         "channel": channel, "q": f"%{q}%" if q else None, "lim": limit})


@router.get("/institutes/{institute_id}/conversations/{conv_id}/messages")
def conversation_messages(conv_id: UUID, after: datetime | None = None, m: Member = Depends(any_member)):
    with db.tx() as conn:
        conv = visible_conversation(conn, m, conv_id)
        if conv["lead_id"]:
            lead = db.one("select name as lead_name, phone as lead_phone, stage as lead_stage from leads where id = %s",
                          (conv["lead_id"],), conn)
            conv = {**conv, **(lead or {})}
        msgs = db.all_("select m.*, p.full_name as sender_name from messages m "
                       "left join profiles p on p.id = m.sender_user_id where m.conversation_id = %s "
                       "and (%s::timestamptz is null or m.created_at > %s) order by m.created_at limit 500",
                       (conv_id, after, after), conn)
    return {"conversation": {**conv, "in_service_window": whatsapp.in_service_window(conv["last_inbound_at"])},
            "messages": msgs}


def _take_over(conn, m: Member, conv: dict) -> None:
    """A human now owns this chat: silence the AI, assign it, and pause the lead's automated follow-ups
    so students never get bot messages on top of a counsellor conversation."""
    db.run("update conversations set handler = 'human', needs_human = false, "
           "assigned_to = coalesce(assigned_to, %s) where id = %s", (m.user.id, conv["id"]), conn)
    if conv["lead_id"]:
        db.run("update leads set assigned_to = coalesce(assigned_to, %s), automation_paused = true where id = %s",
               (m.user.id, conv["lead_id"]), conn)
        db.run("update followup_jobs set status = 'cancelled', last_error = 'human takeover' "
               "where lead_id = %s and status = 'pending'", (conv["lead_id"],), conn)


@router.post("/institutes/{institute_id}/conversations/{conv_id}/takeover")
def takeover(conv_id: UUID, m: Member = Depends(any_member)):
    with db.tx() as conn:
        conv = visible_conversation(conn, m, conv_id, lock=True)
        _take_over(conn, m, conv)
        engine.store_outbound(conn, conv, "A counsellor has joined the conversation.", "system",
                              metadata={"event": "takeover"})
        activity.audit(conn, action="conversation.takeover", entity_type="conversation", entity_id=conv_id,
                       institute_id=m.institute_id, actor_id=m.user.id)
    return {"ok": True}


@router.post("/institutes/{institute_id}/conversations/{conv_id}/release")
def release(conv_id: UUID, m: Member = Depends(any_member)):
    with db.tx() as conn:
        visible_conversation(conn, m, conv_id, lock=True)
        db.run("update conversations set handler = 'ai', needs_human = false where id = %s", (conv_id,), conn)
        activity.audit(conn, action="conversation.released_to_ai", entity_type="conversation", entity_id=conv_id,
                       institute_id=m.institute_id, actor_id=m.user.id)
    return {"ok": True}


@router.post("/institutes/{institute_id}/conversations/{conv_id}/close")
def close(conv_id: UUID, m: Member = Depends(any_member)):
    with db.tx() as conn:
        visible_conversation(conn, m, conv_id, lock=True)
        db.run("update conversations set status = 'closed', needs_human = false where id = %s", (conv_id,), conn)
    return {"ok": True}


class ReplyIn(BaseModel):
    body: str = Field(min_length=1, max_length=4000)


@router.post("/institutes/{institute_id}/conversations/{conv_id}/messages", status_code=201)
def reply(conv_id: UUID, body: ReplyIn, m: Member = Depends(any_member)):
    with db.tx() as conn:
        conv = visible_conversation(conn, m, conv_id, lock=True)
        if conv["channel"] == "whatsapp" and not whatsapp.in_service_window(conv["last_inbound_at"]):
            raise HTTPException(409, "Outside WhatsApp's 24-hour customer service window. "
                                     "Use an approved template follow-up instead.")
        _take_over(conn, m, conv)  # replying implies taking over
        msg = engine.store_outbound(conn, conv, body.body, "counsellor", sender_user_id=m.user.id,
                                    status="queued" if conv["channel"] == "whatsapp" else "sent")
        if conv["lead_id"]:
            db.run("update leads set stage = case when stage = 'new_enquiry' then 'contacted' else stage end, "
                   "first_response_seconds = coalesce(first_response_seconds, extract(epoch from now() - created_at)::int), "
                   "last_interaction_at = now() where id = %s", (conv["lead_id"],), conn)
        phone = None
        if conv["channel"] == "whatsapp" and conv["lead_id"]:
            phone = db.one("select phone from leads where id = %s", (conv["lead_id"],), conn)["phone"]
    if phone:
        whatsapp.deliver_reply(None, m.institute_id, msg["id"], phone, body.body)
    return db.one("select * from messages where id = %s", (msg["id"],))
