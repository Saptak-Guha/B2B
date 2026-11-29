"""Super admin: institutes, subscriptions, manual payment verification, usage/cost, audit, settings."""
import calendar
from datetime import date, timedelta
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field

from .. import db
from ..auth import User, require_super_admin
from ..plans import PLANS
from ..security import client_ip
from ..services import activity

router = APIRouter(prefix="/admin", tags=["admin"])


def add_months(d: date, n: int) -> date:
    y, m = divmod(d.month - 1 + n, 12)
    y, m = d.year + y, m + 1
    return date(y, m, min(d.day, calendar.monthrange(y, m)[1]))


@router.get("/overview")
def overview(_: User = Depends(require_super_admin)):
    with db.tx() as conn:
        inst = db.all_("select status, count(*) as n from institutes group by status", conn=conn)
        mrr = db.one("select coalesce(sum(monthly_price), 0) as mrr, count(*) as paying from subscriptions "
                     "where status = 'active'", conn=conn)
        usage = db.one("""select coalesce(sum(cost_inr), 0) as cost_inr, count(*) filter (where kind = 'ai_reply') as ai_replies,
                                 count(*) filter (where kind = 'wa_outbound') as wa_messages,
                                 coalesce(sum(input_tokens + output_tokens), 0) as tokens
                          from usage_logs where created_at >= date_trunc('month', now())""", conn=conn)
        pending = db.one("select count(*) as n from payments where status = 'submitted'", conn=conn)["n"]
        demos = db.one("select count(*) as n from demo_requests where status = 'new'", conn=conn)["n"]
        revenue = db.all_("""select to_char(date_trunc('month', verified_at), 'YYYY-MM') as month, sum(amount) as amount
                             from payments where status = 'verified' and verified_at >= now() - interval '12 months'
                             group by 1 order by 1""", conn=conn)
        leads = db.one("select count(*) as n from leads where created_at >= date_trunc('month', now())", conn=conn)["n"]
    return {"institutes_by_status": {r["status"]: r["n"] for r in inst}, "mrr": mrr["mrr"],
            "paying_institutes": mrr["paying"], "usage_this_month": usage, "pending_payments": pending,
            "new_demo_requests": demos, "revenue_by_month": revenue, "leads_this_month": leads}


@router.get("/institutes")
def institutes(_: User = Depends(require_super_admin), q: str | None = Query(None, max_length=100),
               status: str | None = None):
    return db.all_("""
        select i.id, i.name, i.slug, i.city, i.status, i.created_at, s.plan, s.status as subscription_status,
               s.current_period_end, s.trial_ends_at, s.monthly_price,
               (select count(*) from leads l where l.institute_id = i.id) as leads,
               (select count(*) from usage_logs u where u.institute_id = i.id and u.kind = 'ai_reply'
                  and u.created_at >= date_trunc('month', now())) as ai_replies_month,
               (select p.email from institute_members m join profiles p on p.id = m.user_id
                  where m.institute_id = i.id and m.role = 'owner' order by m.created_at limit 1) as owner_email
        from institutes i left join subscriptions s on s.institute_id = i.id
        where (%(q)s::text is null or i.name ilike %(q)s) and (%(st)s::text is null or i.status = %(st)s)
        order by i.created_at desc limit 500""", {"q": f"%{q}%" if q else None, "st": status})


class StatusIn(BaseModel):
    status: Literal["trial", "active", "suspended", "cancelled"]
    reason: str = Field("", max_length=300)


@router.post("/institutes/{institute_id}/status")
def set_status(institute_id: UUID, body: StatusIn, request: Request, admin: User = Depends(require_super_admin)):
    with db.tx() as conn:
        if not db.run("update institutes set status = %s where id = %s", (body.status, institute_id), conn):
            raise HTTPException(404, "Institute not found")
        if body.status in ("suspended", "cancelled"):
            db.run("update subscriptions set status = %s where institute_id = %s", (body.status, institute_id), conn)
        activity.audit(conn, action=f"institute.{body.status}", entity_type="institute", entity_id=institute_id,
                       institute_id=institute_id, actor_id=admin.id, metadata={"reason": body.reason},
                       ip=client_ip(request))
    return {"ok": True}


class SubscriptionPatch(BaseModel):
    plan: Literal["starter", "growth", "premium"] | None = None
    status: Literal["trial", "pending_payment", "active", "past_due", "suspended", "cancelled"] | None = None
    monthly_ai_reply_limit: int | None = Field(None, ge=0, le=1_000_000)
    monthly_wa_message_limit: int | None = Field(None, ge=0, le=1_000_000)
    extra_message_price: float | None = Field(None, ge=0, le=100)
    current_period_end: date | None = None
    apply_plan_defaults: bool = False


@router.patch("/subscriptions/{institute_id}")
def update_subscription(institute_id: UUID, body: SubscriptionPatch, admin: User = Depends(require_super_admin)):
    data = body.model_dump(exclude_unset=True, exclude={"apply_plan_defaults"})
    if body.plan and body.apply_plan_defaults:
        p = PLANS[body.plan]
        data.update(monthly_price=p["monthly_price"], setup_fee=p["setup_fee"],
                    monthly_ai_reply_limit=p["monthly_ai_reply_limit"],
                    monthly_wa_message_limit=p["monthly_wa_message_limit"])
    if not data:
        raise HTTPException(422, "Nothing to update")
    with db.tx() as conn:
        sets = ", ".join(f"{k} = %s" for k in data)
        row = db.one(f"update subscriptions set {sets} where institute_id = %s returning *",
                     (*data.values(), institute_id), conn)
        if not row:
            raise HTTPException(404, "Subscription not found")
        activity.audit(conn, action="subscription.updated", entity_type="subscription", entity_id=row["id"],
                       institute_id=institute_id, actor_id=admin.id,
                       metadata={k: str(v) for k, v in data.items()})
    return row


@router.get("/payments")
def payments(_: User = Depends(require_super_admin), status: str | None = "submitted"):
    status = status or None  # "" from the UI's "All" filter means no filter
    return db.all_("""select p.*, i.name as institute_name, s.plan from payments p
                      join institutes i on i.id = p.institute_id left join subscriptions s on s.id = p.subscription_id
                      where (%s::text is null or p.status = %s) order by p.created_at desc limit 300""",
                   (status, status))


class VerifyIn(BaseModel):
    approve: bool
    note: str = Field("", max_length=300)


@router.post("/payments/{payment_id}/verify")
def verify_payment(payment_id: UUID, body: VerifyIn, request: Request, admin: User = Depends(require_super_admin)):
    """Manual verification (UPI/bank). Approving a subscription payment activates/extends the plan."""
    with db.tx() as conn:
        pay = db.one("select * from payments where id = %s for update", (payment_id,), conn)
        if not pay:
            raise HTTPException(404, "Payment not found")
        if pay["status"] != "submitted":
            raise HTTPException(409, f"Payment already {pay['status']}")
        db.run("update payments set status = %s, verified_by = %s, verified_at = now() where id = %s",
               ("verified" if body.approve else "rejected", admin.id, payment_id), conn)
        if body.approve and pay["kind"] in ("subscription", "setup"):
            sub = db.one("select * from subscriptions where institute_id = %s for update", (pay["institute_id"],), conn)
            p = PLANS[sub["plan"]]
            today = date.today()
            start = sub["current_period_end"] if sub["current_period_end"] and sub["current_period_end"] > today else today
            months = pay["months"] if pay["kind"] == "subscription" else 0
            new_end = add_months(start, months) if months else (sub["current_period_end"] or today + timedelta(days=30))
            db.run("""update subscriptions set status = 'active', current_period_start = coalesce(current_period_start, %s),
                      current_period_end = %s,
                      monthly_ai_reply_limit = greatest(monthly_ai_reply_limit, %s),
                      monthly_wa_message_limit = greatest(monthly_wa_message_limit, %s)
                      where id = %s""",
                   (today, new_end, p["monthly_ai_reply_limit"], p["monthly_wa_message_limit"], sub["id"]), conn)
            db.run("update institutes set status = 'active' where id = %s and status in ('trial','suspended')",
                   (pay["institute_id"],), conn)
            activity.notify(conn, institute_id=pay["institute_id"], kind="billing", title="Payment verified",
                            body=f"₹{pay['amount']} received. Subscription active until {new_end:%d %b %Y}.",
                            link="/app/subscription")
        elif not body.approve:
            activity.notify(conn, institute_id=pay["institute_id"], kind="billing", title="Payment could not be verified",
                            body=body.note or "Please contact support with your transaction reference.",
                            link="/app/subscription")
        activity.audit(conn, action="payment.verified" if body.approve else "payment.rejected", entity_type="payment",
                       entity_id=payment_id, institute_id=pay["institute_id"], actor_id=admin.id,
                       metadata={"note": body.note}, ip=client_ip(request))
    return {"ok": True}


@router.get("/usage")
def usage(_: User = Depends(require_super_admin), days: int = Query(30, ge=1, le=365)):
    return db.all_("""select i.name, u.institute_id, count(*) filter (where u.kind = 'ai_reply') as ai_replies,
                             count(*) filter (where u.kind = 'wa_outbound') as wa_messages,
                             sum(u.input_tokens) as input_tokens, sum(u.output_tokens) as output_tokens,
                             round(sum(u.cost_inr), 2) as cost_inr
                      from usage_logs u left join institutes i on i.id = u.institute_id
                      where u.created_at >= now() - make_interval(days => %s)
                      group by i.name, u.institute_id order by cost_inr desc nulls last""", (days,))


@router.get("/audit-logs")
def audit_logs(_: User = Depends(require_super_admin), limit: int = Query(200, le=1000),
               institute_id: UUID | None = None):
    return db.all_("""select a.*, p.email as actor_email, i.name as institute_name from audit_logs a
                      left join profiles p on p.id = a.actor_id left join institutes i on i.id = a.institute_id
                      where (%s::uuid is null or a.institute_id = %s) order by a.created_at desc limit %s""",
                   (institute_id, institute_id, limit))


@router.get("/demo-requests")
def demo_requests(_: User = Depends(require_super_admin)):
    return db.all_("select * from demo_requests order by created_at desc limit 300")


class DemoStatusIn(BaseModel):
    status: Literal["new", "contacted", "closed"]


@router.patch("/demo-requests/{req_id}")
def demo_status(req_id: UUID, body: DemoStatusIn, _: User = Depends(require_super_admin)):
    if not db.run("update demo_requests set status = %s where id = %s", (body.status, req_id)):
        raise HTTPException(404, "Not found")
    return {"ok": True}


@router.get("/settings")
def get_settings_(_: User = Depends(require_super_admin)):
    return {r["key"]: r["value"] for r in db.all_("select key, value from platform_settings order by key")}


class SettingIn(BaseModel):
    key: str = Field(pattern=r"^[a-z0-9_.]{2,64}$")
    value: dict | list | str | int | float | bool


@router.put("/settings")
def put_setting(body: SettingIn, admin: User = Depends(require_super_admin)):
    with db.tx() as conn:
        db.run("insert into platform_settings (key, value) values (%s, %s) "
               "on conflict (key) do update set value = excluded.value, updated_at = now()",
               (body.key, db.Jsonb(body.value)), conn)
        activity.audit(conn, action="platform_setting.updated", entity_type="platform_setting", actor_id=admin.id,
                       metadata={"key": body.key})
    return {"ok": True}
