"""DEV-ONLY stand-in for Supabase Auth (GoTrue), for offline end-to-end testing.

Implements only the endpoints the frontend uses (signup, password sign-in, refresh, get/update user,
logout, recover). Users live in the local database's stub `auth.users` (see supabase/local_stub.sql),
so the real profile trigger and the whole backend run unchanged.

    # backend on local Postgres, verifying HS256 tokens from this stub:
    DATABASE_URL=postgresql://postgres@localhost:54329/admitflow_e2e STUB_JWT_SECRET=... \
        python -m scripts.dev_auth_stub            # listens on 127.0.0.1:9999
    # frontend: NEXT_PUBLIC_SUPABASE_URL=http://localhost:9999

Never use this in production: it refuses to start when ENV=production and binds to localhost only.
"""
import hashlib
import json
import os
import secrets
import time
import uuid

import jwt
import psycopg
import uvicorn
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response

if os.environ.get("ENV") == "production":
    raise SystemExit("dev_auth_stub must never run in production")

DB = os.environ["DATABASE_URL"]
SECRET = os.environ["STUB_JWT_SECRET"]
refresh_tokens: dict[str, str] = {}  # refresh token -> user id (in memory)

app = FastAPI(title="DEV auth stub")
app.add_middleware(CORSMiddleware, allow_origin_regex=r"http://(localhost|127\.0\.0\.1)(:\d+)?",
                   allow_methods=["*"], allow_headers=["*"], allow_credentials=True)


def _conn():
    c = psycopg.connect(DB, autocommit=True)
    c.execute("create table if not exists auth.stub_passwords (user_id uuid primary key, salt bytea, hash bytea)")
    return c


def _hash(pw: str, salt: bytes) -> bytes:
    return hashlib.scrypt(pw.encode(), salt=salt, n=2**14, r=8, p=1)


def _err(status: int, code: str, msg: str) -> JSONResponse:
    return JSONResponse({"code": status, "error_code": code, "msg": msg}, status_code=status)


def _user(row) -> dict:
    uid, email, meta, created = row
    return {"id": str(uid), "aud": "authenticated", "role": "authenticated", "email": email,
            "email_confirmed_at": created.isoformat(), "confirmed_at": created.isoformat(),
            "app_metadata": {"provider": "email", "providers": ["email"]}, "user_metadata": meta or {},
            "identities": [], "created_at": created.isoformat(), "updated_at": created.isoformat()}


def _session(user: dict) -> dict:
    now = int(time.time())
    token = jwt.encode({"sub": user["id"], "email": user["email"], "aud": "authenticated", "role": "authenticated",
                        "iat": now, "exp": now + 3600, "session_id": str(uuid.uuid4()),
                        "user_metadata": user["user_metadata"]}, SECRET, algorithm="HS256")
    rt = secrets.token_urlsafe(24)
    refresh_tokens[rt] = user["id"]
    return {"access_token": token, "token_type": "bearer", "expires_in": 3600, "expires_at": now + 3600,
            "refresh_token": rt, "user": user}


def _load(c, uid=None, email=None):
    q = "select id, email, raw_user_meta_data, created_at from auth.users where " + ("id = %s" if uid else "lower(email) = lower(%s)")
    return c.execute(q, (uid or email,)).fetchone()


@app.post("/auth/v1/signup")
async def signup(request: Request):
    b = await request.json()
    email, pw = (b.get("email") or "").strip(), b.get("password") or ""
    if "@" not in email or len(pw) < 6:
        return _err(422, "validation_failed", "Valid email and a 6+ character password are required")
    with _conn() as c:
        if _load(c, email=email):
            return _err(422, "user_already_exists", "User already registered")

        uid = c.execute("insert into auth.users (email, raw_user_meta_data) values (%s, %s) returning id",
                        (email, json.dumps(b.get("data") or {}))).fetchone()[0]
        salt = os.urandom(16)
        c.execute("insert into auth.stub_passwords values (%s, %s, %s)", (uid, salt, _hash(pw, salt)))
        return _session(_user(_load(c, uid=uid)))


@app.post("/auth/v1/token")
async def token(request: Request):
    grant = request.query_params.get("grant_type")
    b = await request.json()
    with _conn() as c:
        if grant == "password":
            row = _load(c, email=b.get("email") or "")
            pw = c.execute("select salt, hash from auth.stub_passwords where user_id = %s", (row[0],)).fetchone() if row else None
            if not pw or _hash(b.get("password") or "", pw[0]) != pw[1]:
                return _err(400, "invalid_credentials", "Invalid login credentials")
            return _session(_user(row))
        if grant == "refresh_token":
            uid = refresh_tokens.pop(b.get("refresh_token") or "", None)
            if not uid:
                return _err(400, "refresh_token_not_found", "Invalid Refresh Token")
            return _session(_user(_load(c, uid=uid)))
    return _err(400, "unsupported_grant_type", "Unsupported grant type")


def _auth_user(request: Request):
    try:
        claims = jwt.decode(request.headers.get("authorization", "")[7:], SECRET, algorithms=["HS256"],
                            audience="authenticated")
    except jwt.PyJWTError:
        return None
    with _conn() as c:
        return _load(c, uid=claims["sub"])


@app.get("/auth/v1/user")
async def get_user(request: Request):
    row = _auth_user(request)
    return _user(row) if row else _err(401, "bad_jwt", "invalid JWT")


@app.put("/auth/v1/user")
async def update_user(request: Request):
    row = _auth_user(request)
    if not row:
        return _err(401, "bad_jwt", "invalid JWT")
    b = await request.json()
    if b.get("password"):
        salt = os.urandom(16)
        with _conn() as c:
            c.execute("update auth.stub_passwords set salt = %s, hash = %s where user_id = %s",
                      (salt, _hash(b["password"], salt), row[0]))
    return _user(row)


@app.post("/auth/v1/logout")
async def logout():
    return Response(status_code=204)


@app.post("/auth/v1/recover")
async def recover():
    return {}  # the stub sends no email


if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=int(os.environ.get("STUB_PORT", "9999")))
