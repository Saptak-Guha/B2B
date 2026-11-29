"""Integration test harness: real Postgres, real migrations, Supabase auth stubbed locally.

Set TEST_DATABASE_ADMIN_URL to a Postgres server you can create databases on, e.g.
postgresql://postgres@localhost:5432/postgres
"""
import os
import time
import uuid
from pathlib import Path

import jwt
import psycopg
import pytest
from cryptography.fernet import Fernet

ROOT = Path(__file__).resolve().parents[2]
ADMIN_URL = os.environ.get("TEST_DATABASE_ADMIN_URL", "postgresql://postgres@localhost:54329/postgres")
DB_NAME = "admitflow_test"
TEST_URL = ADMIN_URL.rsplit("/", 1)[0] + "/" + DB_NAME
JWT_SECRET = "test-jwt-secret-that-is-long-enough-123456"

os.environ.update({
    "ENV": "test", "DATABASE_URL": TEST_URL, "SUPABASE_JWT_SECRET": JWT_SECRET,
    "ENCRYPTION_KEY": Fernet.generate_key().decode(), "AI_PROVIDER": "mock", "RUN_WORKER": "false",
    "WA_APP_SECRET": "wa-app-secret", "WA_VERIFY_TOKEN": "wa-verify", "APP_BASE_URL": "http://localhost:3000",
    "CORS_ORIGINS": "http://localhost:3000", "AI_EMBEDDINGS": "false",
})


def _create_db():
    with psycopg.connect(ADMIN_URL, autocommit=True) as c:
        c.execute(f"drop database if exists {DB_NAME} with (force)")
        c.execute(f"create database {DB_NAME}")
    with psycopg.connect(TEST_URL, autocommit=True) as c:
        c.execute((ROOT / "supabase/local_stub.sql").read_text(encoding="utf8"))
        for f in sorted((ROOT / "supabase/migrations").glob("*.sql")):
            c.execute(f.read_text(encoding="utf8"))
        # Supabase grants SELECT to authenticated by default; RLS then filters rows.
        c.execute("grant select on all tables in schema public to authenticated")


_create_db()

from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402


@pytest.fixture(scope="session")
def client():
    with TestClient(app) as c:
        yield c


@pytest.fixture
def raw():
    with psycopg.connect(TEST_URL, autocommit=True) as c:
        yield c


def make_user(email: str | None = None, super_admin: bool = False) -> dict:
    email = email or f"{uuid.uuid4().hex[:10]}@test.in"
    with psycopg.connect(TEST_URL, autocommit=True) as c:
        uid = c.execute("insert into auth.users (email, raw_user_meta_data) values (%s, %s) returning id",
                        (email, '{"full_name": "Test User"}')).fetchone()[0]
        if super_admin:
            c.execute("update profiles set is_super_admin = true where id = %s", (uid,))
    token = jwt.encode({"sub": str(uid), "email": email, "aud": "authenticated", "exp": int(time.time()) + 3600},
                       JWT_SECRET, algorithm="HS256")
    return {"id": uid, "email": email, "h": {"Authorization": f"Bearer {token}"}}


@pytest.fixture
def owner():
    return make_user()


@pytest.fixture
def institute(client, owner):
    r = client.post("/api/v1/institutes", headers=owner["h"],
                    json={"name": "Salt Lake Computer Academy", "contact_phone": "+919830000000",
                          "languages": ["en", "bn", "hinglish"]})
    assert r.status_code == 201, r.text
    inst = r.json()
    base = f"/api/v1/institutes/{inst['id']}"
    r = client.post(f"{base}/courses", headers=owner["h"],
                    json={"name": "Python Programming", "duration": "3 months", "fee_amount": 12000,
                          "eligibility": "Class 10 pass", "mode": "hybrid"})
    assert r.status_code == 201, r.text
    inst["course"] = r.json()
    r = client.post(f"{base}/knowledge", headers=owner["h"],
                    json={"title": "Refund policy", "category": "refund",
                          "content": "Refund requests within 7 days of joining receive a full refund."})
    assert r.status_code == 201, r.text
    inst["base"] = base
    inst["owner"] = owner
    return inst


ORIGIN = {"Origin": "http://localhost:3000"}


def widget_session(client, inst, phone="9876543210", consent=False, name="Riya Sen"):
    r = client.post(f"/api/v1/public/widget/{inst['widget_key']}/session", headers=ORIGIN,
                    json={"name": name, "phone": phone, "consent": consent, "visitor_id": uuid.uuid4().hex,
                          "course_id": inst["course"]["id"]})
    assert r.status_code == 200, r.text
    return r.json()["session_token"]


def widget_say(client, inst, token, text):
    r = client.post(f"/api/v1/public/widget/{inst['widget_key']}/messages", headers=ORIGIN,
                    json={"session_token": token, "text": text})
    assert r.status_code == 200, r.text
    return r.json()


@pytest.fixture(autouse=True)
def _reset_rate_limits():
    from app.security import limiter
    limiter._hits.clear()
