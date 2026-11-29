"""Tenant isolation (API + RLS), role enforcement, WhatsApp webhook verification, injection-safe parsing."""
import hashlib
import hmac
import json
import uuid

import pytest

from conftest import ORIGIN, make_user, widget_session


@pytest.fixture
def two_institutes(client):
    a, b = make_user(), make_user()
    ia = client.post("/api/v1/institutes", headers=a["h"], json={"name": "Institute A"}).json()
    ib = client.post("/api/v1/institutes", headers=b["h"], json={"name": "Institute B"}).json()
    lead = client.post(f"/api/v1/institutes/{ia['id']}/leads", headers=a["h"],
                       json={"name": "Secret Student", "phone": "9811111111"}).json()
    return a, b, ia, ib, lead


def test_api_tenant_isolation(client, two_institutes):
    a, b, ia, ib, lead = two_institutes
    base_a = f"/api/v1/institutes/{ia['id']}"
    # B cannot see or touch A's data — and gets 404, not 403, so existence isn't leaked
    for path in ("", "/leads", f"/leads/{lead['id']}", "/courses", "/conversations", "/analytics/overview", "/team"):
        assert client.get(base_a + path, headers=b["h"]).status_code == 404, path
    assert client.patch(f"{base_a}/leads/{lead['id']}", headers=b["h"], json={"stage": "lost"}).status_code == 404
    # B cannot reach A's lead through B's own institute either
    assert client.get(f"/api/v1/institutes/{ib['id']}/leads/{lead['id']}", headers=b["h"]).status_code == 404
    assert client.get(f"/api/v1/institutes/{ib['id']}/leads", headers=b["h"]).json()["total"] == 0


def test_rls_blocks_direct_database_access(two_institutes, raw):
    """Simulates someone using the Supabase anon/authenticated key against PostgREST directly."""
    a, b, ia, ib, lead = two_institutes

    def visible(user_id, table):
        with raw.transaction():
            raw.execute("set local role authenticated")
            raw.execute("select set_config('request.jwt.claims', %s, true)", (json.dumps({"sub": str(user_id)}),))
            n = raw.execute(f"select count(*) from {table}").fetchone()[0]
            raw.execute("reset role")
        return n

    assert visible(a["id"], "leads") == 1
    assert visible(b["id"], "leads") == 0
    assert visible(b["id"], "institutes") == 1  # only their own
    assert visible(a["id"], "institute_integrations") == 0  # secrets never readable by clients
    with raw.transaction():
        raw.execute("set local role anon")
        with pytest.raises(Exception):
            raw.execute("select count(*) from leads")
    # authenticated clients cannot write at all
    with raw.transaction():
        raw.execute("set local role authenticated")
        raw.execute("select set_config('request.jwt.claims', %s, true)", (json.dumps({"sub": str(a["id"])}),))
        with pytest.raises(Exception):
            raw.execute("update leads set stage = 'lost'")


def test_counsellor_sees_only_assigned_or_unassigned(client, institute, raw):
    h = institute["owner"]["h"]
    c1, c2 = make_user(), make_user()
    for c in (c1, c2):
        raw.execute("insert into institute_members (institute_id, user_id, role) values (%s, %s, 'counsellor')",
                    (institute["id"], c["id"]))
    l1 = client.post(f"{institute['base']}/leads", headers=h, json={"name": "For C1", "phone": "9822222221"}).json()
    l2 = client.post(f"{institute['base']}/leads", headers=h, json={"name": "For C2", "phone": "9822222222"}).json()
    client.post(f"{institute['base']}/leads", headers=h, json={"name": "Unassigned", "phone": "9822222223"})
    client.post(f"{institute['base']}/leads/{l1['id']}/assign", headers=h, json={"user_id": str(c1["id"])})
    client.post(f"{institute['base']}/leads/{l2['id']}/assign", headers=h, json={"user_id": str(c2["id"])})

    names = {x["name"] for x in client.get(f"{institute['base']}/leads", headers=c1["h"]).json()["items"]}
    assert names == {"For C1", "Unassigned"}
    assert client.get(f"{institute['base']}/leads/{l2['id']}", headers=c1["h"]).status_code == 404
    # counsellors can't do owner-only things
    assert client.post(f"{institute['base']}/courses", headers=c1["h"], json={"name": "Hack"}).status_code == 403
    assert client.get(f"{institute['base']}/leads/export.csv", headers=c1["h"]).status_code == 403
    assert client.post(f"{institute['base']}/leads/{l2['id']}/assign", headers=c1["h"],
                       json={"user_id": str(c1["id"])}).status_code == 404


def _signed(payload: dict) -> tuple[bytes, dict]:
    body = json.dumps(payload).encode()
    sig = hmac.new(b"wa-app-secret", body, hashlib.sha256).hexdigest()
    return body, {"x-hub-signature-256": f"sha256={sig}", "content-type": "application/json"}


def _wa_text(phone_number_id: str, wa_id: str, text: str, wamid: str) -> dict:
    return {"object": "whatsapp_business_account", "entry": [{"id": "1", "changes": [{"field": "messages", "value": {
        "messaging_product": "whatsapp", "metadata": {"phone_number_id": phone_number_id},
        "contacts": [{"wa_id": wa_id, "profile": {"name": "Ananya"}}],
        "messages": [{"from": wa_id, "id": wamid, "timestamp": "1", "type": "text", "text": {"body": text}}]}}]}]}


def test_whatsapp_webhook(client, institute, raw, monkeypatch):
    from app.services import whatsapp
    sent = []
    monkeypatch.setattr(whatsapp, "_post", lambda pnid, token, payload: sent.append(payload) or f"wamid.out{len(sent)}")
    h = institute["owner"]["h"]
    r = client.put(f"{institute['base']}/integrations/whatsapp", headers=h,
                   json={"phone_number_id": "1234567890", "access_token": "EAAG" + "x" * 40, "verify": False})
    assert r.status_code == 200
    integ = client.get(f"{institute['base']}/integrations", headers=h).json()
    assert integ["whatsapp"]["connected"] and "token" not in json.dumps(integ["whatsapp"]["config"]).lower()

    # verification handshake
    assert client.get("/api/v1/webhooks/whatsapp", params={"hub.mode": "subscribe", "hub.verify_token": "wa-verify",
                                                           "hub.challenge": "42"}).text == "42"
    assert client.get("/api/v1/webhooks/whatsapp", params={"hub.mode": "subscribe", "hub.verify_token": "nope",
                                                           "hub.challenge": "42"}).status_code == 403

    payload = _wa_text("1234567890", "919876500000", "Python course fee kitni hai?", "wamid.in1")
    body, headers = _signed(payload)
    assert client.post("/api/v1/webhooks/whatsapp", content=body,
                       headers={**headers, "x-hub-signature-256": "sha256=bad"}).status_code == 401
    assert client.post("/api/v1/webhooks/whatsapp", content=body, headers=headers).status_code == 200
    assert client.post("/api/v1/webhooks/whatsapp", content=body, headers=headers).status_code == 200  # retry

    lead = raw.execute("select name, phone, source from leads where institute_id = %s", (institute["id"],)).fetchone()
    assert lead == ("Ananya", "+919876500000", "whatsapp")
    inbound = raw.execute("select count(*) from messages where institute_id = %s and direction = 'inbound'",
                          (institute["id"],)).fetchone()[0]
    assert inbound == 1 and len(sent) == 1  # duplicate delivery did not double-process
    assert sent[0]["to"] == "919876500000" and "12,000" in sent[0]["text"]["body"]

    # delivery status updates move forward only
    status = {"object": "whatsapp_business_account", "entry": [{"changes": [{"value": {
        "metadata": {"phone_number_id": "1234567890"},
        "statuses": [{"id": "wamid.out1", "status": "read"}, {"id": "wamid.out1", "status": "delivered"}]}}]}]}
    body, headers = _signed(status)
    client.post("/api/v1/webhooks/whatsapp", content=body, headers=headers)
    assert raw.execute("select status from messages where provider_message_id = 'wamid.out1'").fetchone()[0] == "read"

    # counsellor reply inside the 24h window goes out via WhatsApp
    conv = client.get(f"{institute['base']}/conversations", headers=h).json()[0]
    r = client.post(f"{institute['base']}/conversations/{conv['id']}/messages", headers=h, json={"body": "Hello!"})
    assert r.status_code == 201 and r.json()["provider_message_id"] == "wamid.out2"
    # outside the window it is refused
    raw.execute("update conversations set last_inbound_at = now() - interval '25 hours' where id = %s", (conv["id"],))
    r = client.post(f"{institute['base']}/conversations/{conv['id']}/messages", headers=h, json={"body": "Hello?"})
    assert r.status_code == 409


def test_whatsapp_not_in_starter_plan(client, institute, raw):
    from app.services import whatsapp
    raw.execute("update subscriptions set plan = 'starter' where institute_id = %s", (institute["id"],))
    with pytest.raises(whatsapp.WhatsAppError, match="plan"):
        whatsapp.send_text(None, institute["id"], "+919800000000", "hi")


def test_followup_worker_sends_and_respects_stop_conditions(client, institute, raw, monkeypatch):
    from app import worker
    from app.services import whatsapp
    sent = []
    monkeypatch.setattr(whatsapp, "_post", lambda pnid, token, payload: sent.append(payload) or f"wamid.f{len(sent)}")
    client.put(f"{institute['base']}/integrations/whatsapp", headers=institute["owner"]["h"],
               json={"phone_number_id": "5550001", "access_token": "EAAG" + "y" * 40, "verify": False})
    widget_session(client, institute, phone="9700000001", consent=True, name="Ok Lead")
    widget_session(client, institute, phone="9700000002", consent=True, name="Confirmed Lead")
    raw.execute("update leads set stage = 'admission_confirmed' where name = 'Confirmed Lead' and institute_id = %s",
                (institute["id"],))
    raw.execute("update followup_jobs set scheduled_at = now() - interval '1 minute' where institute_id = %s",
                (institute["id"],))
    worker.run_followups()
    statuses = dict(raw.execute("""select l.name || ':' || r.day_offset, j.status from followup_jobs j
                                   join leads l on l.id = j.lead_id join followup_rules r on r.id = j.rule_id
                                   where j.institute_id = %s""", (institute["id"],)).fetchall())
    # no WA conversation yet → outside 24h window and no approved template → skipped, never sent
    assert statuses["Ok Lead:0"] == "skipped"
    assert statuses["Confirmed Lead:0"] == "skipped"
    assert sent == []

    # give the first lead an approved template on day-0 rule and re-run
    raw.execute("update followup_rules set wa_template_name = 'course_info' where institute_id = %s and day_offset = 0",
                (institute["id"],))
    raw.execute("update followup_jobs set status = 'pending' where institute_id = %s", (institute["id"],))
    worker.run_followups()
    # only Ok Lead's day-0 job has an approved template; the confirmed lead stays stopped
    assert len(sent) == 1 and sent[0]["type"] == "template" and sent[0]["to"] == "919700000001"
