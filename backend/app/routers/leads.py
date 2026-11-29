"""Lead CRM: list/filter, pipeline, notes, assignment, consent, CSV import/export, erasure."""
import csv
import io
from datetime import datetime
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, File, HTTPException, Query, Request, UploadFile
from fastapi.encoders import jsonable_encoder
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, EmailStr, Field

from .. import db
from ..auth import Member, any_member, owner_only
from ..security import client_ip, limiter, normalize_phone
from ..services import activity, followups
from .catalog import _read_csv

router = APIRouter(tags=["leads"])

STAGES = ("new_enquiry", "contacted", "qualified", "counselling_scheduled", "demo_attended",
          "admission_pending", "admission_confirmed", "lost")
Stage = Literal["new_enquiry", "contacted", "qualified", "counselling_scheduled", "demo_attended",
                "admission_pending", "admission_confirmed", "lost"]
Language = Literal["en", "bn", "hi", "hinglish", "banglish"]
Source = Literal["website", "whatsapp", "manual", "csv", "other"]

# Visibility rule shared by every lead query: owners see all, counsellors see assigned + unassigned.
VISIBLE = "(%(role)s = 'owner' or l.assigned_to is null or l.assigned_to = %(uid)s)"


def visible_lead(conn, m: Member, lead_id: UUID, lock: bool = False) -> dict:
    row = db.one(f"select l.* from leads l where l.id = %(id)s and l.institute_id = %(inst)s and {VISIBLE}"
                 + (" for update" if lock else ""),
                 {"id": lead_id, "inst": m.institute_id, "role": m.role, "uid": m.user.id}, conn)
    if not row:
        raise HTTPException(404, "Lead not found")
    return row


class LeadIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    phone: str | None = Field(None, max_length=20)
    email: EmailStr | None = None
    preferred_language: Language = "en"
    interested_course_id: UUID | None = None
    source: Source = "manual"
    consent: bool = False
    consent_evidence: str | None = Field(None, max_length=300)
    is_minor: bool | None = None


class LeadPatch(BaseModel):
    name: str | None = Field(None, min_length=1, max_length=120)
    email: EmailStr | None = None
    phone: str | None = Field(None, max_length=20)
    preferred_language: Language | None = None
    interested_course_id: UUID | None = None
    stage: Stage | None = None
    next_followup_at: datetime | None = None
    automation_paused: bool | None = None
    is_minor: bool | None = None
    guardian_consent: bool | None = None
    lost_reason: str | None = Field(None, max_length=300)


def find_duplicate(conn, institute_id: UUID, phone: str | None, email: str | None) -> dict | None:
    if not phone and not email:
        return None
    return db.one("select id, name, phone, email, stage from leads where institute_id = %s and "
                  "((%s::text is not null and phone = %s) or (%s::text is not null and lower(email) = lower(%s))) "
                  "limit 1", (institute_id, phone, phone, email, email), conn)


@router.get("/institutes/{institute_id}/leads")
def list_leads(m: Member = Depends(any_member), stage: Stage | None = None, q: str | None = Query(None, max_length=100),
               source: Source | None = None, assigned_to: UUID | None = None, course_id: UUID | None = None,
               date_from: datetime | None = None, date_to: datetime | None = None,
               limit: int = Query(50, ge=1, le=500), offset: int = Query(0, ge=0)):
    p = {"inst": m.institute_id, "role": m.role, "uid": m.user.id, "stage": stage, "source": source,
         "assigned": assigned_to, "course": course_id, "from": date_from, "to": date_to,
         "q": f"%{q.strip()}%" if q else None, "lim": limit, "off": offset}
    where = f"""l.institute_id = %(inst)s and {VISIBLE}
        and (%(stage)s::text is null or l.stage = %(stage)s)
        and (%(source)s::text is null or l.source = %(source)s)
        and (%(assigned)s::uuid is null or l.assigned_to = %(assigned)s)
        and (%(course)s::uuid is null or l.interested_course_id = %(course)s)
        and (%(from)s::timestamptz is null or l.created_at >= %(from)s)
        and (%(to)s::timestamptz is null or l.created_at < %(to)s)
        and (%(q)s::text is null or l.name ilike %(q)s or l.phone ilike %(q)s or l.email ilike %(q)s)"""
    with db.tx() as conn:
        total = db.one(f"select count(*) as n from leads l where {where}", p, conn)["n"]
        items = db.all_(f"""select l.*, c.name as course_name, pr.full_name as assigned_name
                            from leads l left join courses c on c.id = l.interested_course_id
                            left join profiles pr on pr.id = l.assigned_to
                            where {where} order by l.created_at desc limit %(lim)s offset %(off)s""", p, conn)
    return {"items": items, "total": total}


@router.post("/institutes/{institute_id}/leads", status_code=201)
def create_lead(body: LeadIn, request: Request, m: Member = Depends(any_member)):
    phone = normalize_phone(body.phone) if body.phone else None
    if body.phone and not phone:
        raise HTTPException(422, "Invalid phone number")
    with db.tx() as conn:
        dup = find_duplicate(conn, m.institute_id, phone, body.email)
        if dup:
            raise HTTPException(409, {"message": "Duplicate lead", "existing": jsonable_encoder(dup)})
        lead = db.one(
            "insert into leads (institute_id, name, phone, email, preferred_language, interested_course_id, source, "
            "is_minor, assigned_to) values (%s,%s,%s,%s,%s,%s,%s,%s,%s) returning *",
            (m.institute_id, body.name, phone, body.email, body.preferred_language, body.interested_course_id,
             body.source, body.is_minor, None if m.is_owner else m.user.id), conn)
        if body.consent:
            if not body.consent_evidence:
                raise HTTPException(422, "consent_evidence is required when recording consent manually")
            followups.record_consent(conn, m.institute_id, lead["id"], "manual", "opt_in", "counsellor",
                                     body.consent_evidence)
        activity.audit(conn, action="lead.created", entity_type="lead", entity_id=lead["id"],
                       institute_id=m.institute_id, actor_id=m.user.id, ip=client_ip(request))
    return lead


@router.get("/institutes/{institute_id}/leads/export.csv")
def export_leads(request: Request, m: Member = Depends(owner_only)):
    limiter.enforce(f"lead-export:{m.institute_id}", 10, 3600)
    rows = db.all_("""select l.name, l.phone, l.email, l.preferred_language, coalesce(c.name, l.interested_course_text) as course,
                      l.source, l.stage, pr.email as assigned_to, l.consent_status, l.last_interaction_at,
                      l.next_followup_at, l.created_at
                      from leads l left join courses c on c.id = l.interested_course_id
                      left join profiles pr on pr.id = l.assigned_to
                      where l.institute_id = %s order by l.created_at desc""", (m.institute_id,))
    buf = io.StringIO()
    cols = ["name", "phone", "email", "preferred_language", "course", "source", "stage", "assigned_to",
            "consent_status", "last_interaction_at", "next_followup_at", "created_at"]
    w = csv.DictWriter(buf, fieldnames=cols)
    w.writeheader()
    for r in rows:
        # neutralise spreadsheet formula injection
        w.writerow({k: ("'" + str(v) if isinstance(v, str) and v[:1] in "=+-@" else v) for k, v in r.items()})
    activity.audit(None, action="lead.exported", entity_type="lead", institute_id=m.institute_id,
                   actor_id=m.user.id, metadata={"rows": len(rows)}, ip=client_ip(request))
    return StreamingResponse(iter([buf.getvalue()]), media_type="text/csv",
                             headers={"Content-Disposition": "attachment; filename=leads.csv"})


@router.post("/institutes/{institute_id}/leads/import-csv")
def import_leads(file: UploadFile = File(...), m: Member = Depends(owner_only)):
    """Columns: name, phone, email, course. Imported leads have consent 'unknown' (no automation)."""
    created, skipped, errs = 0, 0, []
    with db.tx() as conn:
        for i, r in enumerate(_read_csv(file), start=2):
            phone = normalize_phone(r.get("phone"))
            if not r.get("name") and not phone:
                errs.append({"row": i, "error": "name or phone required"}); continue
            if r.get("phone") and not phone:
                errs.append({"row": i, "error": "invalid phone"}); continue
            if find_duplicate(conn, m.institute_id, phone, r.get("email") or None):
                skipped += 1; continue
            db.run("insert into leads (institute_id, name, phone, email, interested_course_text, source) "
                   "values (%s,%s,%s,%s,%s,'csv')",
                   (m.institute_id, r.get("name")[:120] or None, phone, r.get("email") or None,
                    r.get("course") or None), conn)
            created += 1
    return {"created": created, "duplicates_skipped": skipped, "errors": errs}


@router.get("/institutes/{institute_id}/leads/duplicates")
def duplicates(m: Member = Depends(owner_only)):
    """Possible duplicates the phone constraint can't catch: same email, or very similar names + same course."""
    return db.all_("""
        select a.id as lead_a, a.name as name_a, a.phone as phone_a, b.id as lead_b, b.name as name_b, b.phone as phone_b,
               case when lower(a.email) = lower(b.email) then 'same email' else 'similar name' end as reason
        from leads a join leads b on a.institute_id = b.institute_id and a.id < b.id
        where a.institute_id = %s and (lower(a.email) = lower(b.email)
           or (similarity(a.name, b.name) > 0.8 and a.interested_course_id is not distinct from b.interested_course_id))
        limit 100""", (m.institute_id,))


@router.get("/institutes/{institute_id}/leads/{lead_id}")
def get_lead(lead_id: UUID, m: Member = Depends(any_member)):
    with db.tx() as conn:
        lead = visible_lead(conn, m, lead_id)
        return {
            **lead,
            "notes": db.all_("select n.*, p.full_name as author_name from lead_notes n "
                             "left join profiles p on p.id = n.author_id where n.lead_id = %s "
                             "order by n.created_at desc", (lead_id,), conn),
            "conversations": db.all_("select id, channel, handler, needs_human, status, last_message_at "
                                     "from conversations where lead_id = %s order by last_message_at desc",
                                     (lead_id,), conn),
            "appointments": db.all_("select a.*, s.starts_at, s.ends_at from appointments a join availability_slots s "
                                    "on s.id = a.slot_id where a.lead_id = %s order by s.starts_at desc",
                                    (lead_id,), conn),
            "consent_history": db.all_("select channel, action, source, evidence, created_at from consent_records "
                                       "where lead_id = %s order by created_at desc", (lead_id,), conn),
            "followups": db.all_("select j.id, j.status, j.scheduled_at, j.sent_at, j.last_error, r.name as rule_name "
                                 "from followup_jobs j join followup_rules r on r.id = j.rule_id "
                                 "where j.lead_id = %s order by j.scheduled_at", (lead_id,), conn),
            "assignments": db.all_("select a.created_at, p.full_name as assigned_name, b.full_name as by_name "
                                   "from lead_assignments a left join profiles p on p.id = a.assigned_to "
                                   "left join profiles b on b.id = a.assigned_by where a.lead_id = %s "
                                   "order by a.created_at desc", (lead_id,), conn),
        }


@router.patch("/institutes/{institute_id}/leads/{lead_id}")
def update_lead(lead_id: UUID, body: LeadPatch, request: Request, m: Member = Depends(any_member)):
    data = body.model_dump(exclude_unset=True)
    if "phone" in data and data["phone"]:
        data["phone"] = normalize_phone(data["phone"])
        if not data["phone"]:
            raise HTTPException(422, "Invalid phone number")
    with db.tx() as conn:
        before = visible_lead(conn, m, lead_id, lock=True)
        if data:
            sets = ", ".join(f"{k} = %s" for k in data)
            try:
                with conn.transaction():
                    db.run(f"update leads set {sets} where id = %s", (*data.values(), lead_id), conn)
            except Exception as e:
                if "leads_institute_phone_uq" in str(e):
                    raise HTTPException(409, "Another lead already has this phone number") from None
                raise
        after = db.one("select * from leads where id = %s", (lead_id,), conn)
        # automation side effects
        if followups.stop_reason(after):
            followups.cancel_pending(conn, lead_id, followups.stop_reason(after))
        elif before["automation_paused"] and not after["automation_paused"]:
            followups.schedule_for_lead(conn, m.institute_id, lead_id)
        if "stage" in data and data["stage"] != before["stage"]:
            if data["stage"] == "contacted" and before["stage"] == "new_enquiry" and after["first_response_seconds"] is None:
                db.run("update leads set first_response_seconds = extract(epoch from now() - created_at)::int "
                       "where id = %s", (lead_id,), conn)
            activity.audit(conn, action="lead.stage_changed", entity_type="lead", entity_id=lead_id,
                           institute_id=m.institute_id, actor_id=m.user.id,
                           metadata={"from": before["stage"], "to": data["stage"]}, ip=client_ip(request))
        elif data:
            activity.audit(conn, action="lead.updated", entity_type="lead", entity_id=lead_id,
                           institute_id=m.institute_id, actor_id=m.user.id, metadata={"fields": list(data)})
    return after


class AssignIn(BaseModel):
    user_id: UUID | None


@router.post("/institutes/{institute_id}/leads/{lead_id}/assign")
def assign_lead(lead_id: UUID, body: AssignIn, m: Member = Depends(any_member)):
    with db.tx() as conn:
        lead = visible_lead(conn, m, lead_id, lock=True)
        if not m.is_owner and not (lead["assigned_to"] is None and body.user_id == m.user.id):
            raise HTTPException(403, "Counsellors can only claim unassigned leads for themselves")
        if body.user_id and not db.one("select 1 as x from institute_members where institute_id = %s and user_id = %s "
                                       "and is_active", (m.institute_id, body.user_id), conn):
            raise HTTPException(422, "User is not an active member of this institute")
        db.run("update leads set assigned_to = %s where id = %s", (body.user_id, lead_id), conn)
        db.run("update conversations set assigned_to = %s where lead_id = %s", (body.user_id, lead_id), conn)
        db.run("insert into lead_assignments (institute_id, lead_id, assigned_to, assigned_by) values (%s,%s,%s,%s)",
               (m.institute_id, lead_id, body.user_id, m.user.id), conn)
        if body.user_id and body.user_id != m.user.id:
            activity.notify(conn, institute_id=m.institute_id, user_id=body.user_id, kind="lead",
                            title="Lead assigned to you", body=lead["name"] or lead["phone"] or "",
                            link=f"/app/leads/{lead_id}")
        activity.audit(conn, action="lead.assigned", entity_type="lead", entity_id=lead_id,
                       institute_id=m.institute_id, actor_id=m.user.id,
                       metadata={"to": str(body.user_id) if body.user_id else None})
    return {"ok": True}


class NoteIn(BaseModel):
    body: str = Field(min_length=1, max_length=5000)


@router.post("/institutes/{institute_id}/leads/{lead_id}/notes", status_code=201)
def add_note(lead_id: UUID, body: NoteIn, m: Member = Depends(any_member)):
    with db.tx() as conn:
        visible_lead(conn, m, lead_id)
        return db.one("insert into lead_notes (institute_id, lead_id, author_id, body) values (%s,%s,%s,%s) returning *",
                      (m.institute_id, lead_id, m.user.id, body.body), conn)


class ConsentIn(BaseModel):
    action: Literal["opt_in", "opt_out"]
    evidence: str = Field(min_length=3, max_length=300)  # e.g. "Verbal consent on call 12 Dec 4pm"


@router.post("/institutes/{institute_id}/leads/{lead_id}/consent")
def set_consent(lead_id: UUID, body: ConsentIn, m: Member = Depends(any_member)):
    with db.tx() as conn:
        visible_lead(conn, m, lead_id)
        followups.record_consent(conn, m.institute_id, lead_id, "manual", body.action, "counsellor", body.evidence)
        activity.audit(conn, action=f"consent.{body.action}", entity_type="lead", entity_id=lead_id,
                       institute_id=m.institute_id, actor_id=m.user.id)
        return db.one("select * from leads where id = %s", (lead_id,), conn)


@router.delete("/institutes/{institute_id}/leads/{lead_id}", status_code=204)
def erase_lead(lead_id: UUID, request: Request, m: Member = Depends(owner_only)):
    """Right-to-erasure: deletes the lead and (via cascade) notes, appointments, consent records; conversations
    are detached and their messages deleted."""
    with db.tx() as conn:
        visible_lead(conn, m, lead_id)
        db.run("delete from messages where conversation_id in (select id from conversations where lead_id = %s)",
               (lead_id,), conn)
        db.run("delete from conversations where lead_id = %s", (lead_id,), conn)
        db.run("delete from leads where id = %s", (lead_id,), conn)
        activity.audit(conn, action="lead.erased", entity_type="lead", entity_id=lead_id,
                       institute_id=m.institute_id, actor_id=m.user.id, ip=client_ip(request))
