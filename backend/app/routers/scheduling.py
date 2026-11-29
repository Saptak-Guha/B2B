"""Availability slots, appointments, follow-up rules."""
from datetime import date, datetime, time, timedelta
from typing import Literal
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Query
from psycopg import errors
from pydantic import BaseModel, Field, model_validator

from .. import db
from ..auth import Member, any_member, owner_only
from ..services import activity, booking
from .leads import visible_lead

router = APIRouter(tags=["scheduling"])
IST = ZoneInfo("Asia/Kolkata")
Kind = Literal["demo", "counselling"]


def _booking_error(e: booking.BookingError) -> HTTPException:
    code = 409 if e.code in ("slot_full", "already_booked", "same_slot") else 404 if "not_found" in e.code else 422
    return HTTPException(code, {"code": e.code, "message": e.message})


def _counsellor_ok(conn, m: Member, counsellor_id: UUID | None) -> None:
    if counsellor_id is None:
        return
    if not m.is_owner and counsellor_id != m.user.id:
        raise HTTPException(403, "Counsellors can only manage their own availability")
    if not db.one("select 1 as x from institute_members where institute_id = %s and user_id = %s and is_active",
                  (m.institute_id, counsellor_id), conn):
        raise HTTPException(422, "Counsellor is not a member of this institute")


class SlotIn(BaseModel):
    kind: Kind
    starts_at: datetime
    ends_at: datetime
    capacity: int = Field(1, ge=1, le=500)
    counsellor_id: UUID | None = None
    course_id: UUID | None = None

    @model_validator(mode="after")
    def check(self):
        if self.starts_at.tzinfo is None:
            self.starts_at = self.starts_at.replace(tzinfo=IST)
            self.ends_at = self.ends_at.replace(tzinfo=IST) if self.ends_at.tzinfo is None else self.ends_at
        if self.ends_at <= self.starts_at:
            raise ValueError("ends_at must be after starts_at")
        return self


class BulkSlotsIn(BaseModel):
    kind: Kind
    date_from: date
    date_to: date
    weekdays: list[int] = Field(min_length=1)  # 0=Mon … 6=Sun
    start_time: time
    end_time: time
    duration_minutes: int = Field(30, ge=10, le=480)
    capacity: int = Field(1, ge=1, le=500)
    counsellor_id: UUID | None = None
    course_id: UUID | None = None

    @model_validator(mode="after")
    def check(self):
        if self.date_to < self.date_from or (self.date_to - self.date_from).days > 62:
            raise ValueError("date range must be 0–62 days")
        if self.end_time <= self.start_time:
            raise ValueError("end_time must be after start_time")
        if any(d < 0 or d > 6 for d in self.weekdays):
            raise ValueError("weekdays must be 0–6")
        return self


def _insert_slot(conn, m: Member, s: dict) -> dict:
    try:
        with conn.transaction():
            return db.one("insert into availability_slots (institute_id, counsellor_id, course_id, kind, starts_at, "
                          "ends_at, capacity) values (%s,%s,%s,%s,%s,%s,%s) returning *",
                          (m.institute_id, s["counsellor_id"], s["course_id"], s["kind"], s["starts_at"],
                           s["ends_at"], s["capacity"]), conn)
    except errors.ExclusionViolation:
        return None


@router.get("/institutes/{institute_id}/slots")
def list_slots(m: Member = Depends(any_member), date_from: datetime | None = None, date_to: datetime | None = None,
               kind: Kind | None = None):
    return db.all_("""
        select s.*, p.full_name as counsellor_name, c.name as course_name,
               (select count(*) from appointments a where a.slot_id = s.id and a.status = 'booked') as booked
        from availability_slots s left join profiles p on p.id = s.counsellor_id
        left join courses c on c.id = s.course_id
        where s.institute_id = %(inst)s and s.is_active
          and s.starts_at >= coalesce(%(from)s, now() - interval '1 day')
          and (%(to)s::timestamptz is null or s.starts_at < %(to)s)
          and (%(kind)s::text is null or s.kind = %(kind)s)
        order by s.starts_at limit 500""",
        {"inst": m.institute_id, "from": date_from, "to": date_to, "kind": kind})


@router.post("/institutes/{institute_id}/slots", status_code=201)
def create_slot(body: SlotIn, m: Member = Depends(any_member)):
    with db.tx() as conn:
        _counsellor_ok(conn, m, body.counsellor_id)
        row = _insert_slot(conn, m, body.model_dump())
        if not row:
            raise HTTPException(409, "Counsellor already has an overlapping slot")
    return row


@router.post("/institutes/{institute_id}/slots/bulk", status_code=201)
def bulk_slots(body: BulkSlotsIn, m: Member = Depends(any_member)):
    created, overlaps = 0, 0
    with db.tx() as conn:
        _counsellor_ok(conn, m, body.counsellor_id)
        d = body.date_from
        while d <= body.date_to:
            if d.weekday() in body.weekdays:
                t = datetime.combine(d, body.start_time, IST)
                end_of_day = datetime.combine(d, body.end_time, IST)
                while t + timedelta(minutes=body.duration_minutes) <= end_of_day:
                    if t > datetime.now(IST):
                        s = {"kind": body.kind, "starts_at": t, "ends_at": t + timedelta(minutes=body.duration_minutes),
                             "capacity": body.capacity, "counsellor_id": body.counsellor_id, "course_id": body.course_id}
                        if _insert_slot(conn, m, s):
                            created += 1
                        else:
                            overlaps += 1
                    t += timedelta(minutes=body.duration_minutes)
                    if created > 1000:
                        raise HTTPException(422, "Too many slots in one request (max 1000)")
            d += timedelta(days=1)
    return {"created": created, "skipped_overlaps": overlaps}


@router.delete("/institutes/{institute_id}/slots/{slot_id}", status_code=204)
def deactivate_slot(slot_id: UUID, m: Member = Depends(any_member)):
    with db.tx() as conn:
        slot = db.one("select * from availability_slots where id = %s and institute_id = %s", (slot_id, m.institute_id), conn)
        if not slot:
            raise HTTPException(404, "Slot not found")
        _counsellor_ok(conn, m, slot["counsellor_id"])
        if db.one("select 1 as x from appointments where slot_id = %s and status = 'booked'", (slot_id,), conn):
            raise HTTPException(409, "Slot has active bookings — reschedule or cancel them first")
        db.run("update availability_slots set is_active = false where id = %s", (slot_id,), conn)


@router.get("/institutes/{institute_id}/appointments")
def list_appointments(m: Member = Depends(any_member), date_from: datetime | None = None,
                      date_to: datetime | None = None,
                      status: Literal["booked", "cancelled", "completed", "no_show"] | None = None,
                      limit: int = Query(200, ge=1, le=500)):
    return db.all_("""
        select a.*, s.starts_at, s.ends_at, s.counsellor_id, p.full_name as counsellor_name,
               l.name as lead_name, l.phone as lead_phone, c.name as course_name
        from appointments a join availability_slots s on s.id = a.slot_id
        join leads l on l.id = a.lead_id
        left join profiles p on p.id = s.counsellor_id
        left join courses c on c.id = s.course_id
        where a.institute_id = %(inst)s
          and (%(from)s::timestamptz is null or s.starts_at >= %(from)s)
          and (%(to)s::timestamptz is null or s.starts_at < %(to)s)
          and (%(status)s::text is null or a.status = %(status)s)
          and (%(role)s = 'owner' or s.counsellor_id is null or s.counsellor_id = %(uid)s
               or l.assigned_to = %(uid)s)
        order by s.starts_at limit %(lim)s""",
        {"inst": m.institute_id, "from": date_from, "to": date_to, "status": status, "lim": limit,
         "role": m.role, "uid": m.user.id})


class BookIn(BaseModel):
    slot_id: UUID
    lead_id: UUID
    notes: str = Field("", max_length=1000)


@router.post("/institutes/{institute_id}/appointments", status_code=201)
def create_appointment(body: BookIn, m: Member = Depends(any_member)):
    try:
        with db.tx() as conn:
            visible_lead(conn, m, body.lead_id)
            return booking.book(conn, m.institute_id, body.slot_id, body.lead_id, "dashboard", body.notes, m.user.id)
    except booking.BookingError as e:
        raise _booking_error(e) from None


class RescheduleIn(BaseModel):
    slot_id: UUID


@router.post("/institutes/{institute_id}/appointments/{appointment_id}/reschedule")
def reschedule(appointment_id: UUID, body: RescheduleIn, m: Member = Depends(any_member)):
    try:
        with db.tx() as conn:
            return booking.reschedule(conn, m.institute_id, appointment_id, body.slot_id, m.user.id)
    except booking.BookingError as e:
        raise _booking_error(e) from None


class StatusIn(BaseModel):
    status: Literal["cancelled", "completed", "no_show"]


@router.post("/institutes/{institute_id}/appointments/{appointment_id}/status")
def appointment_status(appointment_id: UUID, body: StatusIn, m: Member = Depends(any_member)):
    try:
        with db.tx() as conn:
            return booking.set_status(conn, m.institute_id, appointment_id, body.status, m.user.id)
    except booking.BookingError as e:
        raise _booking_error(e) from None


# ---------------------------------------------------------------- follow-up rules
class RuleIn(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    day_offset: int = Field(ge=0, le=60)
    channel: Literal["whatsapp", "email"] = "whatsapp"
    message_template: str = Field(min_length=1, max_length=1000)
    wa_template_name: str | None = Field(None, pattern=r"^[a-z0-9_]{1,512}$")
    is_active: bool = True


class RulePatch(BaseModel):
    name: str | None = Field(None, min_length=2, max_length=120)
    day_offset: int | None = Field(None, ge=0, le=60)
    message_template: str | None = Field(None, min_length=1, max_length=1000)
    wa_template_name: str | None = Field(None, pattern=r"^[a-z0-9_]{1,512}$")
    is_active: bool | None = None


@router.get("/institutes/{institute_id}/followup-rules")
def list_rules(m: Member = Depends(any_member)):
    return db.all_("""select r.*,
        (select count(*) from followup_jobs j where j.rule_id = r.id and j.status = 'pending') as pending,
        (select count(*) from followup_jobs j where j.rule_id = r.id and j.status = 'sent') as sent
        from followup_rules r where institute_id = %s order by day_offset""", (m.institute_id,))


@router.post("/institutes/{institute_id}/followup-rules", status_code=201)
def create_rule(body: RuleIn, m: Member = Depends(owner_only)):
    try:
        return db.one("insert into followup_rules (institute_id, name, day_offset, channel, message_template, "
                      "wa_template_name, is_active) values (%s,%s,%s,%s,%s,%s,%s) returning *",
                      (m.institute_id, body.name, body.day_offset, body.channel, body.message_template,
                       body.wa_template_name, body.is_active))
    except errors.UniqueViolation:
        raise HTTPException(409, "A rule already exists for this day and channel") from None


@router.patch("/institutes/{institute_id}/followup-rules/{rule_id}")
def update_rule(rule_id: UUID, body: RulePatch, m: Member = Depends(owner_only)):
    data = body.model_dump(exclude_unset=True)
    with db.tx() as conn:
        if data:
            sets = ", ".join(f"{k} = %s" for k in data)
            row = db.one(f"update followup_rules set {sets} where id = %s and institute_id = %s returning *",
                         (*data.values(), rule_id, m.institute_id), conn)
        else:
            row = db.one("select * from followup_rules where id = %s and institute_id = %s", (rule_id, m.institute_id), conn)
        if not row:
            raise HTTPException(404, "Rule not found")
        if data.get("is_active") is False:
            db.run("update followup_jobs set status = 'cancelled', last_error = 'rule disabled' "
                   "where rule_id = %s and status = 'pending'", (rule_id,), conn)
        activity.audit(conn, action="followup_rule.updated", entity_type="followup_rule", entity_id=rule_id,
                       institute_id=m.institute_id, actor_id=m.user.id)
    return row


@router.delete("/institutes/{institute_id}/followup-rules/{rule_id}", status_code=204)
def delete_rule(rule_id: UUID, m: Member = Depends(owner_only)):
    if not db.run("delete from followup_rules where id = %s and institute_id = %s", (rule_id, m.institute_id)):
        raise HTTPException(404, "Rule not found")


@router.get("/institutes/{institute_id}/followup-jobs")
def list_jobs(m: Member = Depends(any_member), status: str | None = None, limit: int = Query(100, le=500)):
    return db.all_("""select j.*, r.name as rule_name, l.name as lead_name from followup_jobs j
                      join followup_rules r on r.id = j.rule_id join leads l on l.id = j.lead_id
                      where j.institute_id = %s and (%s::text is null or j.status = %s)
                      order by j.scheduled_at desc limit %s""", (m.institute_id, status, status, limit))
