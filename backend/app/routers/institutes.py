import re
import secrets
from datetime import datetime, timedelta, timezone
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, EmailStr, Field, HttpUrl

from .. import db
from ..auth import Member, User, any_member, current_user, owner_only, require_member
from ..plans import PLANS, TRIAL_DAYS, TRIAL_PLAN
from ..security import client_ip, limiter
from ..services import activity, followups

router = APIRouter(tags=["institutes"])

Language = Literal["en", "bn", "hi", "hinglish", "banglish"]


class MeUpdate(BaseModel):
    full_name: str | None = Field(None, max_length=120)
    phone: str | None = Field(None, max_length=20)


@router.get("/me")
def me(user: User = Depends(current_user)):
    profile = db.one("select id, email, full_name, phone, is_super_admin from profiles where id = %s", (user.id,))
    memberships = db.all_(
        "select i.id as institute_id, i.name, i.slug, i.status, i.onboarding_completed, m.role "
        "from institute_members m join institutes i on i.id = m.institute_id "
        "where m.user_id = %s and m.is_active order by m.created_at", (user.id,))
    return {**profile, "memberships": memberships}


@router.patch("/me")
def update_me(body: MeUpdate, user: User = Depends(current_user)):
    data = body.model_dump(exclude_unset=True)
    if data:
        db.run("update profiles set full_name = coalesce(%s, full_name), phone = coalesce(%s, phone) where id = %s",
               (data.get("full_name"), data.get("phone"), user.id))
    return me(user)


class InstituteCreate(BaseModel):
    name: str = Field(min_length=2, max_length=160)
    contact_email: EmailStr | None = None
    contact_phone: str | None = Field(None, max_length=20)
    address: str | None = Field(None, max_length=500)
    city: str = Field("Kolkata", max_length=80)
    website: HttpUrl | None = None
    languages: list[Language] = ["en"]
    business_hours: dict = {}


class InstituteUpdate(BaseModel):
    name: str | None = Field(None, min_length=2, max_length=160)
    contact_email: EmailStr | None = None
    contact_phone: str | None = Field(None, max_length=20)
    address: str | None = Field(None, max_length=500)
    city: str | None = Field(None, max_length=80)
    website: HttpUrl | None = None
    languages: list[Language] | None = None
    business_hours: dict | None = None
    allowed_domains: list[str] | None = Field(None, max_length=20)
    widget_branding: dict | None = None
    ai_settings: dict | None = None
    data_retention_days: int | None = Field(None, ge=30, le=3650)
    onboarding_completed: bool | None = None


def _slugify(name: str) -> str:
    base = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:60] or "institute"
    return f"{base}-{secrets.token_hex(3)}"


def _clean_domain(d: str) -> str:
    d = re.sub(r"^https?://", "", d.strip().lower()).split("/")[0].split(":")[0]
    if not re.fullmatch(r"[a-z0-9.-]+\.[a-z]{2,}|localhost", d):
        raise HTTPException(422, f"Invalid domain: {d}")
    return d


@router.post("/institutes", status_code=201)
def create_institute(body: InstituteCreate, request: Request, user: User = Depends(current_user)):
    limiter.enforce(f"create-inst:{user.id}", 5, 3600)
    with db.tx() as conn:
        owned = db.one("select count(*) as n from institute_members where user_id = %s and role = 'owner'",
                       (user.id,), conn)["n"]
        if owned >= 3 and not user.is_super_admin:
            raise HTTPException(409, "Account already owns the maximum number of institutes")
        inst = db.one(
            "insert into institutes (name, slug, contact_email, contact_phone, address, city, website, languages, "
            "business_hours) values (%s,%s,%s,%s,%s,%s,%s,%s,%s) returning *",
            (body.name, _slugify(body.name), body.contact_email, body.contact_phone, body.address, body.city,
             str(body.website) if body.website else None, body.languages, db.Jsonb(body.business_hours)), conn)
        db.run("insert into institute_members (institute_id, user_id, role) values (%s,%s,'owner')",
               (inst["id"], user.id), conn)
        p = PLANS[TRIAL_PLAN]
        db.run("insert into subscriptions (institute_id, plan, status, monthly_price, setup_fee, "
               "monthly_ai_reply_limit, monthly_wa_message_limit, trial_ends_at) values (%s,%s,'trial',%s,%s,%s,%s,%s)",
               (inst["id"], TRIAL_PLAN, p["monthly_price"], p["setup_fee"], 300, 200,
                datetime.now(timezone.utc) + timedelta(days=TRIAL_DAYS)), conn)
        followups.install_default_rules(conn, inst["id"])
        activity.audit(conn, action="institute.created", entity_type="institute", entity_id=inst["id"],
                       institute_id=inst["id"], actor_id=user.id, ip=client_ip(request))
    return inst


@router.get("/institutes/{institute_id}")
def get_institute(m: Member = Depends(require_member(allow_suspended=True))):
    inst = db.one("select * from institutes where id = %s", (m.institute_id,))
    return {**inst, "my_role": m.role}


@router.patch("/institutes/{institute_id}")
def update_institute(body: InstituteUpdate, request: Request, m: Member = Depends(owner_only)):
    data = body.model_dump(exclude_unset=True)
    if "website" in data and data["website"] is not None:
        data["website"] = str(data["website"])
    if "allowed_domains" in data and data["allowed_domains"] is not None:
        data["allowed_domains"] = sorted({_clean_domain(d) for d in data["allowed_domains"] if d.strip()})
    if "widget_branding" in data and data["widget_branding"] is not None:
        b = data["widget_branding"]
        color = b.get("primary_color", "#0F766E")
        if not re.fullmatch(r"#[0-9a-fA-F]{6}", color):
            raise HTTPException(422, "primary_color must be a hex colour like #0F766E")
        data["widget_branding"] = {"primary_color": color, "greeting": str(b.get("greeting", ""))[:300],
                                   "title": str(b.get("title", ""))[:60]}
    if "ai_settings" in data and data["ai_settings"] is not None:
        a = data["ai_settings"]
        data["ai_settings"] = {"custom_instructions": str(a.get("custom_instructions", ""))[:1500],
                               "max_followups": max(0, min(10, int(a.get("max_followups", 4)))),
                               "model": a.get("model") or None}
    if not data:
        return get_institute(m)
    cols = list(data)
    vals = [db.Jsonb(data[c]) if isinstance(data[c], dict) else data[c] for c in cols]
    sets = ", ".join(f"{c} = %s" for c in cols)  # column names come from the pydantic model, not user input
    with db.tx() as conn:
        db.run(f"update institutes set {sets} where id = %s", (*vals, m.institute_id), conn)
        activity.audit(conn, action="institute.updated", entity_type="institute", entity_id=m.institute_id,
                       institute_id=m.institute_id, actor_id=m.user.id, metadata={"fields": cols},
                       ip=client_ip(request))
    return get_institute(m)


@router.post("/institutes/{institute_id}/widget-key/rotate")
def rotate_widget_key(m: Member = Depends(owner_only)):
    with db.tx() as conn:
        row = db.one("update institutes set widget_key = 'pk_' || encode(gen_random_bytes(18), 'hex') "
                     "where id = %s returning widget_key", (m.institute_id,), conn)
        activity.audit(conn, action="widget_key.rotated", entity_type="institute", entity_id=m.institute_id,
                       institute_id=m.institute_id, actor_id=m.user.id)
    return row


# ---------------------------------------------------------------- branches
class BranchIn(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    address: str | None = Field(None, max_length=500)
    phone: str | None = Field(None, max_length=20)


@router.get("/institutes/{institute_id}/branches")
def list_branches(m: Member = Depends(any_member)):
    return db.all_("select * from branches where institute_id = %s order by name", (m.institute_id,))


@router.post("/institutes/{institute_id}/branches", status_code=201)
def create_branch(body: BranchIn, m: Member = Depends(owner_only)):
    sub = db.one("select plan from subscriptions where institute_id = %s", (m.institute_id,))
    count = db.one("select count(*) as n from branches where institute_id = %s", (m.institute_id,))["n"]
    if count >= 1 and (not sub or sub["plan"] != "premium"):
        raise HTTPException(402, "Multiple branches require the Premium plan")
    return db.one("insert into branches (institute_id, name, address, phone) values (%s,%s,%s,%s) returning *",
                  (m.institute_id, body.name, body.address, body.phone))


@router.delete("/institutes/{institute_id}/branches/{branch_id}", status_code=204)
def delete_branch(branch_id: UUID, m: Member = Depends(owner_only)):
    if not db.run("delete from branches where id = %s and institute_id = %s", (branch_id, m.institute_id)):
        raise HTTPException(404, "Branch not found")


# ---------------------------------------------------------------- notifications & audit
@router.get("/institutes/{institute_id}/notifications")
def notifications(unread: bool = False, m: Member = Depends(require_member(allow_suspended=True))):
    return db.all_(
        "select * from notifications where institute_id = %s "
        "and (user_id is null or user_id = %s) and (%s = false or read_at is null) "
        "and (%s = 'owner' or user_id = %s or kind in ('handover','lead','booking','reminder')) "
        "order by created_at desc limit 50",
        (m.institute_id, m.user.id, unread, m.role, m.user.id))


@router.post("/institutes/{institute_id}/notifications/read", status_code=204)
def mark_read(m: Member = Depends(require_member(allow_suspended=True))):
    db.run("update notifications set read_at = now() where institute_id = %s and read_at is null "
           "and (user_id is null or user_id = %s)", (m.institute_id, m.user.id))


@router.get("/institutes/{institute_id}/audit-logs")
def audit_logs(limit: int = 100, m: Member = Depends(owner_only)):
    return db.all_("select a.*, p.email as actor_email from audit_logs a left join profiles p on p.id = a.actor_id "
                   "where a.institute_id = %s order by a.created_at desc limit %s",
                   (m.institute_id, min(limit, 500)))


# ---------------------------------------------------------------- data export / deletion (DPDP)
EXPORT_TABLES = ["courses", "batches", "knowledge_documents", "leads", "lead_notes", "conversations", "messages",
                 "availability_slots", "appointments", "followup_rules", "consent_records", "payments"]


@router.get("/institutes/{institute_id}/export")
def export_all(request: Request, m: Member = Depends(require_member("owner", allow_suspended=True))):
    limiter.enforce(f"export:{m.institute_id}", 5, 3600)
    out = {"institute": db.one("select * from institutes where id = %s", (m.institute_id,))}
    with db.tx() as conn:
        for t in EXPORT_TABLES:  # fixed allow-list of table names
            out[t] = db.all_(f"select * from {t} where institute_id = %s", (m.institute_id,), conn)
        activity.audit(conn, action="institute.exported", entity_type="institute", entity_id=m.institute_id,
                       institute_id=m.institute_id, actor_id=m.user.id, ip=client_ip(request))
    return out


class DeleteConfirm(BaseModel):
    confirm_name: str


@router.delete("/institutes/{institute_id}", status_code=204)
def delete_institute(body: DeleteConfirm, request: Request,
                     m: Member = Depends(require_member("owner", allow_suspended=True))):
    with db.tx() as conn:
        inst = db.one("select name from institutes where id = %s", (m.institute_id,), conn)
        if body.confirm_name.strip() != inst["name"]:
            raise HTTPException(422, "Institute name does not match")
        activity.audit(conn, action="institute.deleted", entity_type="institute", entity_id=m.institute_id,
                       actor_id=m.user.id, metadata={"name": inst["name"]}, ip=client_ip(request))
        db.run("delete from institutes where id = %s", (m.institute_id,), conn)
