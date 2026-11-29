"""Appointment booking. Double-booking is prevented by row-locking the slot inside the
transaction (capacity check) plus a partial unique index on (slot_id, lead_id)."""
from datetime import datetime, timezone
from urllib.parse import urlencode
from uuid import UUID

from psycopg import Connection, errors

from .. import db
from . import activity

EARLY_STAGES = ("new_enquiry", "contacted", "qualified")


class BookingError(Exception):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code
        self.message = message


def available_slots(conn: Connection, institute_id: UUID, kind: str | None = None, course_id: UUID | None = None,
                    limit: int = 30) -> list[dict]:
    return db.all_(
        """
        select s.id, s.kind, s.starts_at, s.ends_at, s.capacity, s.course_id, s.counsellor_id,
               s.capacity - count(a.id) as remaining
        from availability_slots s
        left join appointments a on a.slot_id = s.id and a.status = 'booked'
        where s.institute_id = %(inst)s and s.is_active and s.starts_at > now()
          and (%(kind)s::text is null or s.kind = %(kind)s)
          and (%(course)s::uuid is null or s.course_id is null or s.course_id = %(course)s)
        group by s.id
        having s.capacity - count(a.id) > 0
        order by s.starts_at
        limit %(lim)s
        """,
        {"inst": institute_id, "kind": kind, "course": course_id, "lim": limit}, conn,
    )


def _lock_slot(conn: Connection, institute_id: UUID, slot_id: UUID) -> dict:
    slot = db.one("select * from availability_slots where id = %s and institute_id = %s for update",
                  (slot_id, institute_id), conn)
    if not slot or not slot["is_active"]:
        raise BookingError("slot_not_found", "This slot is not available.")
    if slot["starts_at"] <= datetime.now(slot["starts_at"].tzinfo):
        raise BookingError("slot_past", "This slot has already started.")
    taken = db.one("select count(*) as n from appointments where slot_id = %s and status = 'booked'",
                   (slot_id,), conn)["n"]
    if taken >= slot["capacity"]:
        raise BookingError("slot_full", "Sorry, this slot was just booked. Please choose another.")
    return slot


def book(conn: Connection, institute_id: UUID, slot_id: UUID, lead_id: UUID, via: str,
         notes: str = "", actor_id: UUID | None = None) -> dict:
    lead = db.one("select id, name, stage from leads where id = %s and institute_id = %s", (lead_id, institute_id), conn)
    if not lead:
        raise BookingError("lead_not_found", "Lead not found.")
    slot = _lock_slot(conn, institute_id, slot_id)
    try:
        with conn.transaction():  # savepoint so a unique violation doesn't poison the outer tx
            appt = db.one(
                "insert into appointments (institute_id, slot_id, lead_id, kind, booked_via, notes) "
                "values (%s,%s,%s,%s,%s,%s) returning *",
                (institute_id, slot_id, lead_id, slot["kind"], via, notes[:1000]), conn,
            )
    except errors.UniqueViolation:
        raise BookingError("already_booked", "You already have a booking in this slot.") from None
    if lead["stage"] in EARLY_STAGES:
        db.run("update leads set stage = 'counselling_scheduled' where id = %s", (lead_id,), conn)
    activity.notify(conn, institute_id=institute_id, user_id=slot["counsellor_id"], kind="booking",
                    title=f"New {slot['kind']} booking",
                    body=f"{lead['name'] or 'A student'} booked {slot['starts_at']:%d %b %I:%M %p}",
                    link="/app/appointments")
    activity.audit(conn, action="appointment.booked", entity_type="appointment", entity_id=appt["id"],
                   institute_id=institute_id, actor_id=actor_id, metadata={"via": via, "slot_id": str(slot_id)})
    return {**appt, "starts_at": slot["starts_at"], "ends_at": slot["ends_at"]}


def reschedule(conn: Connection, institute_id: UUID, appointment_id: UUID, new_slot_id: UUID,
               actor_id: UUID | None = None) -> dict:
    appt = db.one("select * from appointments where id = %s and institute_id = %s and status = 'booked' for update",
                  (appointment_id, institute_id), conn)
    if not appt:
        raise BookingError("appointment_not_found", "Active appointment not found.")
    if appt["slot_id"] == new_slot_id:
        raise BookingError("same_slot", "Appointment is already in this slot.")
    slot = _lock_slot(conn, institute_id, new_slot_id)
    try:
        with conn.transaction():
            row = db.one("update appointments set slot_id = %s, kind = %s, reminder_sent_at = null "
                         "where id = %s returning *", (new_slot_id, slot["kind"], appointment_id), conn)
    except errors.UniqueViolation:
        raise BookingError("already_booked", "Lead already has a booking in that slot.") from None
    activity.audit(conn, action="appointment.rescheduled", entity_type="appointment", entity_id=appointment_id,
                   institute_id=institute_id, actor_id=actor_id,
                   metadata={"from": str(appt["slot_id"]), "to": str(new_slot_id)})
    return {**row, "starts_at": slot["starts_at"], "ends_at": slot["ends_at"]}


def set_status(conn: Connection, institute_id: UUID, appointment_id: UUID, status: str,
               actor_id: UUID | None = None) -> dict:
    row = db.one("update appointments set status = %s where id = %s and institute_id = %s returning *",
                 (status, appointment_id, institute_id), conn)
    if not row:
        raise BookingError("appointment_not_found", "Appointment not found.")
    if status == "completed" and row["kind"] == "demo":
        db.run("update leads set stage = 'demo_attended' where id = %s and stage in "
               "('new_enquiry','contacted','qualified','counselling_scheduled')", (row["lead_id"],), conn)
    activity.audit(conn, action=f"appointment.{status}", entity_type="appointment", entity_id=appointment_id,
                   institute_id=institute_id, actor_id=actor_id)
    return row


def google_calendar_link(title: str, starts_at: datetime, ends_at: datetime, details: str = "") -> str:
    """'Add to Google Calendar' link — zero-cost calendar sync without OAuth."""
    fmt = "%Y%m%dT%H%M%SZ"
    q = urlencode({"action": "TEMPLATE", "text": title, "details": details,
                   "dates": f"{starts_at.astimezone(timezone.utc):{fmt}}/{ends_at.astimezone(timezone.utc):{fmt}}"})
    return f"https://calendar.google.com/calendar/render?{q}"
