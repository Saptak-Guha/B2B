"""Dashboard analytics. Everything is computed from real rows; nothing is synthesised."""
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends

from .. import db
from ..auth import Member, any_member
from .leads import STAGES

router = APIRouter(tags=["analytics"])


@router.get("/institutes/{institute_id}/analytics/overview")
def overview(m: Member = Depends(any_member), date_from: datetime | None = None, date_to: datetime | None = None):
    to = date_to or datetime.now(timezone.utc)
    frm = date_from or to - timedelta(days=30)
    p = {"inst": m.institute_id, "from": frm, "to": to}
    with db.tx() as conn:
        k = db.one("""
            select count(*) as total_enquiries,
                   count(*) filter (where stage = 'new_enquiry') as new_leads,
                   count(*) filter (where stage in ('qualified','counselling_scheduled','demo_attended',
                                                    'admission_pending','admission_confirmed')) as qualified_leads,
                   count(*) filter (where stage = 'admission_confirmed') as admissions,
                   round(avg(first_response_seconds))::int as avg_response_seconds
            from leads where institute_id = %(inst)s and created_at >= %(from)s and created_at < %(to)s""", p, conn)
        demo = db.one("""select count(*) as n from appointments a where a.institute_id = %(inst)s
                         and a.kind = 'demo' and a.status <> 'cancelled'
                         and a.created_at >= %(from)s and a.created_at < %(to)s""", p, conn)["n"]
        convs = db.one("""
            select count(*) filter (where handler = 'ai' and not needs_human) as ai_handled,
                   count(*) filter (where handler = 'human' or needs_human) as human_handled,
                   count(*) filter (where needs_human) as awaiting_human
            from conversations where institute_id = %(inst)s and created_at >= %(from)s and created_at < %(to)s""", p, conn)
        pending = db.one("select count(*) as n from followup_jobs where institute_id = %(inst)s and status = 'pending'",
                         p, conn)["n"]
        funnel_rows = db.all_("""select stage, count(*) as n from leads where institute_id = %(inst)s
                                 and created_at >= %(from)s and created_at < %(to)s group by stage""", p, conn)
        daily = db.all_("""
            select to_char(d, 'YYYY-MM-DD') as day, coalesce(x.n, 0) as enquiries, coalesce(y.n, 0) as admissions
            from generate_series((%(from)s at time zone 'Asia/Kolkata')::date, (%(to)s at time zone 'Asia/Kolkata')::date,
                                 interval '1 day') d
            left join (select (created_at at time zone 'Asia/Kolkata')::date as day, count(*) n from leads
                       where institute_id = %(inst)s and created_at >= %(from)s and created_at < %(to)s group by 1) x
                   on x.day = d::date
            left join (select (updated_at at time zone 'Asia/Kolkata')::date as day, count(*) n from leads
                       where institute_id = %(inst)s and stage = 'admission_confirmed'
                         and updated_at >= %(from)s and updated_at < %(to)s group by 1) y
                   on y.day = d::date
            order by d""", p, conn)
        monthly = db.all_("""
            select to_char(date_trunc('month', created_at at time zone 'Asia/Kolkata'), 'YYYY-MM') as month,
                   count(*) as enquiries, count(*) filter (where stage = 'admission_confirmed') as admissions
            from leads where institute_id = %(inst)s and created_at >= now() - interval '12 months'
            group by 1 order by 1""", p, conn)
        sources = db.all_("""select source, count(*) as n from leads where institute_id = %(inst)s
                             and created_at >= %(from)s and created_at < %(to)s group by source order by n desc""", p, conn)
        courses = db.all_("""select coalesce(c.name, l.interested_course_text, 'Not specified') as course, count(*) as n
                             from leads l left join courses c on c.id = l.interested_course_id
                             where l.institute_id = %(inst)s and l.created_at >= %(from)s and l.created_at < %(to)s
                             group by 1 order by n desc limit 10""", p, conn)
        recent = db.all_("""select c.id, c.channel, c.handler, c.needs_human, c.last_message_at, l.name as lead_name,
                            (select body from messages where conversation_id = c.id order by created_at desc limit 1) as last_message
                            from conversations c left join leads l on l.id = c.lead_id
                            where c.institute_id = %(inst)s order by c.last_message_at desc limit 6""", p, conn)
        upcoming = db.all_("""select a.id, a.kind, s.starts_at, l.name as lead_name, pr.full_name as counsellor_name
                              from appointments a join availability_slots s on s.id = a.slot_id
                              join leads l on l.id = a.lead_id left join profiles pr on pr.id = s.counsellor_id
                              where a.institute_id = %(inst)s and a.status = 'booked' and s.starts_at >= now()
                              order by s.starts_at limit 6""", p, conn)
    counts = {r["stage"]: r["n"] for r in funnel_rows}
    total = k["total_enquiries"] or 0
    return {
        "range": {"from": frm, "to": to},
        "kpis": {**k, "demo_bookings": demo, "pending_followups": pending, **convs,
                 "conversion_rate": round(100 * k["admissions"] / total, 1) if total else 0.0},
        "funnel": [{"stage": s, "count": counts.get(s, 0)} for s in STAGES],
        "daily": daily, "monthly": monthly, "sources": sources, "courses": courses,
        "recent_conversations": recent, "upcoming_appointments": upcoming,
    }
