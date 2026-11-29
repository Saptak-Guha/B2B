"""Team management, subscription & manual payments, integrations (WhatsApp, widget)."""
from decimal import Decimal
from typing import Literal
from uuid import UUID

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, EmailStr, Field

from .. import db
from ..auth import Member, owner_only, require_member
from ..config import get_settings
from ..plans import PLANS
from ..security import client_ip, encrypt, limiter
from ..services import activity, whatsapp

router = APIRouter(tags=["account"])


@router.get("/plans")
def plans():
    return PLANS


# ---------------------------------------------------------------- team
@router.get("/institutes/{institute_id}/team")
def team(m: Member = Depends(require_member())):
    return db.all_("""select m.id, m.user_id, m.role, m.is_active, m.created_at, p.email, p.full_name, p.phone,
                      (select count(*) from leads l where l.assigned_to = m.user_id and l.institute_id = m.institute_id
                         and l.stage not in ('admission_confirmed','lost')) as open_leads
                      from institute_members m join profiles p on p.id = m.user_id
                      where m.institute_id = %s order by m.role desc, p.full_name""", (m.institute_id,))


class InviteIn(BaseModel):
    email: EmailStr
    full_name: str = Field(min_length=1, max_length=120)
    role: Literal["owner", "counsellor"] = "counsellor"


def _supabase_invite(email: str, full_name: str) -> UUID | None:
    s = get_settings()
    if not (s.supabase_url and s.supabase_service_role_key):
        raise HTTPException(503, "Team invites need SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY on the server")
    r = httpx.post(f"{s.supabase_url.rstrip('/')}/auth/v1/invite", timeout=15,
                   headers={"apikey": s.supabase_service_role_key,
                            "Authorization": f"Bearer {s.supabase_service_role_key}"},
                   json={"email": email, "data": {"full_name": full_name},
                         "redirect_to": f"{s.app_base_url}/reset-password"})
    if r.status_code in (200, 201):
        return UUID(r.json()["id"])
    if r.status_code == 422:  # already registered: fall through to profile lookup
        return None
    raise HTTPException(502, "Could not send invite email")


@router.post("/institutes/{institute_id}/team", status_code=201)
def invite(body: InviteIn, request: Request, m: Member = Depends(owner_only)):
    limiter.enforce(f"invite:{m.institute_id}", 20, 3600)
    existing = db.one("select id from profiles where lower(email) = lower(%s)", (body.email,))
    user_id = existing["id"] if existing else _supabase_invite(body.email, body.full_name)
    if user_id is None:
        existing = db.one("select id from profiles where lower(email) = lower(%s)", (body.email,))
        if not existing:
            raise HTTPException(409, "User exists in auth but has no profile yet; ask them to log in once")
        user_id = existing["id"]
    with db.tx() as conn:
        db.run("insert into profiles (id, email, full_name) values (%s,%s,%s) on conflict (id) do nothing",
               (user_id, body.email, body.full_name), conn)
        row = db.one("insert into institute_members (institute_id, user_id, role) values (%s,%s,%s) "
                     "on conflict (institute_id, user_id) do update set is_active = true, role = excluded.role "
                     "returning *", (m.institute_id, user_id, body.role), conn)
        activity.audit(conn, action="member.invited", entity_type="member", entity_id=row["id"],
                       institute_id=m.institute_id, actor_id=m.user.id,
                       metadata={"role": body.role}, ip=client_ip(request))
    return row


class MemberPatch(BaseModel):
    role: Literal["owner", "counsellor"] | None = None
    is_active: bool | None = None


@router.patch("/institutes/{institute_id}/team/{member_id}")
def update_member(member_id: UUID, body: MemberPatch, m: Member = Depends(owner_only)):
    with db.tx() as conn:
        target = db.one("select * from institute_members where id = %s and institute_id = %s for update",
                        (member_id, m.institute_id), conn)
        if not target:
            raise HTTPException(404, "Member not found")
        role = body.role or target["role"]
        active = target["is_active"] if body.is_active is None else body.is_active
        if target["role"] == "owner" and (role != "owner" or not active):
            owners = db.one("select count(*) as n from institute_members where institute_id = %s and role = 'owner' "
                            "and is_active", (m.institute_id,), conn)["n"]
            if owners <= 1:
                raise HTTPException(409, "An institute must keep at least one active owner")
        row = db.one("update institute_members set role = %s, is_active = %s where id = %s returning *",
                     (role, active, member_id), conn)
        if not active:  # release their open work back to the pool
            db.run("update leads set assigned_to = null where institute_id = %s and assigned_to = %s",
                   (m.institute_id, target["user_id"]), conn)
            db.run("update conversations set assigned_to = null where institute_id = %s and assigned_to = %s",
                   (m.institute_id, target["user_id"]), conn)
        activity.audit(conn, action="member.updated", entity_type="member", entity_id=member_id,
                       institute_id=m.institute_id, actor_id=m.user.id, metadata={"role": role, "active": active})
    return row


# ---------------------------------------------------------------- subscription & payments
@router.get("/institutes/{institute_id}/subscription")
def subscription(m: Member = Depends(require_member("owner", allow_suspended=True))):
    with db.tx() as conn:
        sub = db.one("select * from subscriptions where institute_id = %s", (m.institute_id,), conn)
        usage = db.one("""select count(*) filter (where kind = 'ai_reply') as ai_replies,
                                 count(*) filter (where kind = 'wa_outbound') as wa_messages,
                                 coalesce(sum(input_tokens + output_tokens), 0) as tokens
                          from usage_logs where institute_id = %s
                            and created_at >= date_trunc('month', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata'""",
                       (m.institute_id,), conn)
        payments = db.all_("select * from payments where institute_id = %s order by created_at desc", (m.institute_id,), conn)
    extra = max(0, usage["wa_messages"] - (sub["monthly_wa_message_limit"] if sub else 0))
    return {"subscription": sub, "plan": PLANS.get(sub["plan"]) if sub else None, "usage": usage,
            "overage": {"wa_messages": extra,
                        "amount": float(extra * (sub["extra_message_price"] if sub else Decimal(0)))},
            "payments": payments}


class PlanIn(BaseModel):
    plan: Literal["starter", "growth", "premium"]


@router.post("/institutes/{institute_id}/subscription/plan")
def choose_plan(body: PlanIn, m: Member = Depends(require_member("owner", allow_suspended=True))):
    """Owner selects a plan. Billing activation happens when the super admin verifies a payment."""
    p = PLANS[body.plan]
    with db.tx() as conn:
        sub = db.one("""update subscriptions set plan = %s, monthly_price = %s, setup_fee = %s,
                        monthly_ai_reply_limit = case when status = 'trial' then monthly_ai_reply_limit else %s end,
                        monthly_wa_message_limit = case when status = 'trial' then monthly_wa_message_limit else %s end,
                        status = case when status = 'trial' then 'pending_payment' else status end
                        where institute_id = %s returning *""",
                     (body.plan, p["monthly_price"], p["setup_fee"], p["monthly_ai_reply_limit"],
                      p["monthly_wa_message_limit"], m.institute_id), conn)
        activity.audit(conn, action="subscription.plan_selected", entity_type="subscription", entity_id=sub["id"],
                       institute_id=m.institute_id, actor_id=m.user.id, metadata={"plan": body.plan})
    return sub


class PaymentIn(BaseModel):
    amount: Decimal = Field(gt=0, le=1_000_000)
    kind: Literal["setup", "subscription", "addon"]
    method: Literal["upi", "bank_transfer", "cash", "cheque"]
    reference: str = Field(min_length=3, max_length=120)  # UPI txn id / UTR
    months: int = Field(1, ge=1, le=24)


@router.post("/institutes/{institute_id}/payments", status_code=201)
def submit_payment(body: PaymentIn, request: Request, m: Member = Depends(require_member("owner", allow_suspended=True))):
    limiter.enforce(f"payment:{m.institute_id}", 10, 3600)
    sub = db.one("select id from subscriptions where institute_id = %s", (m.institute_id,))
    try:
        with db.tx() as conn:
            row = db.one("insert into payments (institute_id, subscription_id, amount, kind, method, reference, months) "
                         "values (%s,%s,%s,%s,%s,%s,%s) returning *",
                         (m.institute_id, sub["id"] if sub else None, body.amount, body.kind, body.method,
                          body.reference.strip(), body.months), conn)
            activity.audit(conn, action="payment.submitted", entity_type="payment", entity_id=row["id"],
                           institute_id=m.institute_id, actor_id=m.user.id, ip=client_ip(request),
                           metadata={"amount": str(body.amount)})
        return row
    except Exception as e:
        if "payments_method_reference_key" in str(e):
            raise HTTPException(409, "This payment reference was already submitted") from None
        raise


# ---------------------------------------------------------------- integrations
@router.get("/institutes/{institute_id}/integrations")
def integrations(m: Member = Depends(owner_only)):
    s = get_settings()
    inst = db.one("select widget_key, allowed_domains from institutes where id = %s", (m.institute_id,))
    wa = db.one("select config, status, updated_at from institute_integrations where institute_id = %s "
                "and provider = 'whatsapp'", (m.institute_id,))
    snippet = (f'<script src="{s.api_base_url}/widget.js" data-key="{inst["widget_key"]}" async></script>')
    return {"widget": {"key": inst["widget_key"], "snippet": snippet, "allowed_domains": inst["allowed_domains"]},
            "whatsapp": {"connected": bool(wa and wa["status"] == "connected"),
                         "config": wa["config"] if wa else None, "status": wa["status"] if wa else None,
                         "webhook_url": f"{s.api_base_url}/api/v1/webhooks/whatsapp",
                         "verify_token_configured": bool(s.wa_verify_token)},
            "google_calendar": {"mode": "add-to-calendar links (two-way sync not yet implemented)"}}


class WhatsAppIn(BaseModel):
    phone_number_id: str = Field(pattern=r"^\d{5,30}$")
    waba_id: str | None = Field(None, pattern=r"^\d{5,30}$")
    display_phone: str | None = Field(None, max_length=30)
    access_token: str = Field(min_length=20, max_length=1000)
    verify: bool = True


@router.put("/institutes/{institute_id}/integrations/whatsapp")
def connect_whatsapp(body: WhatsAppIn, request: Request, m: Member = Depends(owner_only)):
    s = get_settings()
    if body.verify:
        try:
            r = httpx.get(f"{s.wa_api_base}/{s.wa_graph_version}/{body.phone_number_id}",
                          params={"fields": "display_phone_number,verified_name"},
                          headers={"Authorization": f"Bearer {body.access_token}"}, timeout=10)
        except httpx.HTTPError:
            raise HTTPException(502, "Could not reach Meta Graph API") from None
        if r.status_code != 200:
            raise HTTPException(422, "Meta rejected these credentials (check phone number ID and token)")
        body.display_phone = body.display_phone or r.json().get("display_phone_number")
    config = {"phone_number_id": body.phone_number_id, "waba_id": body.waba_id, "display_phone": body.display_phone}
    try:
        with db.tx() as conn:
            db.run("""insert into institute_integrations (institute_id, provider, config, secret_encrypted, status)
                      values (%s, 'whatsapp', %s, %s, 'connected')
                      on conflict (institute_id, provider) do update
                      set config = excluded.config, secret_encrypted = excluded.secret_encrypted, status = 'connected'""",
                   (m.institute_id, db.Jsonb(config), encrypt(body.access_token)), conn)
            activity.audit(conn, action="integration.whatsapp_connected", entity_type="integration",
                           institute_id=m.institute_id, actor_id=m.user.id, ip=client_ip(request),
                           metadata={"phone_number_id": body.phone_number_id})
    except Exception as e:
        if "integrations_wa_phone_uq" in str(e):
            raise HTTPException(409, "This WhatsApp number is already connected to another institute") from None
        raise
    return {"connected": True, "config": config}


@router.delete("/institutes/{institute_id}/integrations/whatsapp", status_code=204)
def disconnect_whatsapp(m: Member = Depends(owner_only)):
    with db.tx() as conn:
        db.run("delete from institute_integrations where institute_id = %s and provider = 'whatsapp'",
               (m.institute_id,), conn)
        activity.audit(conn, action="integration.whatsapp_disconnected", entity_type="integration",
                       institute_id=m.institute_id, actor_id=m.user.id)


class WATestIn(BaseModel):
    to: str = Field(min_length=8, max_length=20)


@router.post("/institutes/{institute_id}/integrations/whatsapp/test")
def test_whatsapp(body: WATestIn, m: Member = Depends(owner_only)):
    """Sends Meta's pre-approved 'hello_world' template — works in the Cloud API sandbox."""
    limiter.enforce(f"wa-test:{m.institute_id}", 5, 3600)
    from ..security import normalize_phone
    phone = normalize_phone(body.to)
    if not phone:
        raise HTTPException(422, "Invalid phone number")
    try:
        wamid = whatsapp.send_template(None, m.institute_id, phone, "hello_world", [], lang_code="en_US")
    except whatsapp.WhatsAppError as e:
        raise HTTPException(502, str(e)) from None
    return {"sent": True, "message_id": wamid}
