"""Supabase JWT verification + tenant membership enforcement.

The institute_id in a URL is never trusted on its own: every tenant route resolves the
caller's membership row from the database before doing anything.
"""
from dataclasses import dataclass
from functools import lru_cache
from uuid import UUID

import jwt
from fastapi import Depends, HTTPException, Path, Request, status

from . import db
from .config import get_settings


@dataclass(frozen=True)
class User:
    id: UUID
    email: str
    is_super_admin: bool


@dataclass(frozen=True)
class Member:
    user: User
    institute_id: UUID
    role: str  # owner | counsellor
    institute_status: str

    @property
    def is_owner(self) -> bool:
        return self.role == "owner"


@lru_cache
def _jwks_client() -> jwt.PyJWKClient:
    s = get_settings()
    return jwt.PyJWKClient(f"{s.supabase_url.rstrip('/')}/auth/v1/.well-known/jwks.json", cache_keys=True)


def decode_token(token: str) -> dict:
    s = get_settings()
    try:
        if s.supabase_jwt_secret:
            return jwt.decode(token, s.supabase_jwt_secret, algorithms=["HS256"], audience="authenticated")
        key = _jwks_client().get_signing_key_from_jwt(token).key
        return jwt.decode(token, key, algorithms=["ES256", "RS256"], audience="authenticated")
    except jwt.PyJWTError as e:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid or expired session") from e


def current_user(request: Request) -> User:
    header = request.headers.get("authorization", "")
    if not header.lower().startswith("bearer "):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Missing bearer token")
    claims = decode_token(header[7:])
    uid = UUID(claims["sub"])
    row = db.one("select id, email, is_super_admin from profiles where id = %s", (uid,))
    if row is None:
        # Trigger normally creates the profile; recover if the auth user predates the migration.
        row = db.one(
            "insert into profiles (id, email, full_name) values (%s, %s, %s) "
            "on conflict (id) do update set email = excluded.email returning id, email, is_super_admin",
            (uid, claims.get("email", ""), (claims.get("user_metadata") or {}).get("full_name", "")),
        )
    return User(id=row["id"], email=row["email"], is_super_admin=row["is_super_admin"])


def require_super_admin(user: User = Depends(current_user)) -> User:
    if not user.is_super_admin:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Super admin only")
    return user


def require_member(*roles: str, allow_suspended: bool = False):
    """Dependency factory: caller must be an active member of {institute_id} with one of `roles`."""
    allowed = set(roles or ("owner", "counsellor"))

    def dep(institute_id: UUID = Path(...), user: User = Depends(current_user)) -> Member:
        row = db.one(
            "select m.role, i.status from institute_members m join institutes i on i.id = m.institute_id "
            "where m.institute_id = %s and m.user_id = %s and m.is_active",
            (institute_id, user.id),
        )
        if row is None:
            # 404, not 403: don't confirm another tenant's institute exists
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Institute not found")
        if row["role"] not in allowed:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Insufficient role")
        if row["status"] in ("suspended", "cancelled") and not allow_suspended:
            raise HTTPException(status.HTTP_402_PAYMENT_REQUIRED, "Institute account is suspended")
        return Member(user=user, institute_id=institute_id, role=row["role"], institute_status=row["status"])

    return dep


any_member = require_member("owner", "counsellor")
owner_only = require_member("owner")
