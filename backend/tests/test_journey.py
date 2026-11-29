"""MVP acceptance journey: onboarding → courses → chatbot → CRM → booking → handover → analytics."""
from datetime import datetime, timedelta, timezone

from conftest import ORIGIN, make_user, widget_say, widget_session


def test_owner_onboarding(client, owner):
    r = client.get("/api/v1/me", headers=owner["h"])
    assert r.status_code == 200 and r.json()["memberships"] == []
    r = client.post("/api/v1/institutes", headers=owner["h"], json={"name": "Howrah Skills Hub"})
    inst = r.json()
    assert r.status_code == 201 and inst["status"] == "trial" and inst["widget_key"].startswith("pk_")
    me = client.get("/api/v1/me", headers=owner["h"]).json()
    assert me["memberships"][0]["role"] == "owner"
    sub = client.get(f"/api/v1/institutes/{inst['id']}/subscription", headers=owner["h"]).json()
    assert sub["subscription"]["status"] == "trial"
    rules = client.get(f"/api/v1/institutes/{inst['id']}/followup-rules", headers=owner["h"]).json()
    assert [r["day_offset"] for r in rules] == [0, 1, 3, 7]


def test_unauthenticated_rejected(client):
    assert client.get("/api/v1/me").status_code == 401
    assert client.get("/api/v1/me", headers={"Authorization": "Bearer garbage"}).status_code == 401


def test_chatbot_answers_from_course_data_and_creates_lead(client, institute):
    token = widget_session(client, institute)
    r = widget_say(client, institute, token, "What is the fee for Python course?")
    assert r["sender"] == "ai"
    assert "12,000" in r["reply"] and "Python Programming" in r["reply"]  # mock quotes verified catalogue line

    leads = client.get(f"{institute['base']}/leads", headers=institute["owner"]["h"]).json()
    assert leads["total"] == 1
    lead = leads["items"][0]
    assert lead["phone"] == "+919876543210" and lead["source"] == "website"
    assert lead["interested_course_id"] == institute["course"]["id"]

    # duplicate detection: same phone from a new browser reuses the lead
    widget_session(client, institute, phone="+91 98765 43210")
    assert client.get(f"{institute['base']}/leads", headers=institute["owner"]["h"]).json()["total"] == 1


def test_ai_unknown_answer_flags_human(client, institute):
    token = widget_session(client, institute)
    r = widget_say(client, institute, token, "Do you offer hostel accommodation?")
    assert "don't have verified information" in r["reply"]
    convs = client.get(f"{institute['base']}/conversations", headers=institute["owner"]["h"]).json()
    assert convs[0]["needs_human"] is True  # low confidence → flagged for a counsellor


def test_widget_rejects_unlisted_origin(client, institute):
    r = client.get(f"/api/v1/public/widget/{institute['widget_key']}/config",
                   headers={"Origin": "https://evil.example.com"})
    assert r.status_code == 403
    client.patch(institute["base"], headers=institute["owner"]["h"], json={"allowed_domains": ["https://www.example.com/"]})
    r = client.get(f"/api/v1/public/widget/{institute['widget_key']}/config",
                   headers={"Origin": "https://www.example.com"})
    assert r.status_code == 200 and r.json()["institute_name"] == "Salt Lake Computer Academy"


def test_widget_session_token_cannot_be_forged(client, institute):
    r = client.post(f"/api/v1/public/widget/{institute['widget_key']}/messages", headers=ORIGIN,
                    json={"session_token": "00000000-0000-0000-0000-000000000000.deadbeef", "text": "hi"})
    assert r.status_code == 401


def test_lead_stage_update_and_notes(client, institute):
    widget_session(client, institute)
    h = institute["owner"]["h"]
    lead = client.get(f"{institute['base']}/leads", headers=h).json()["items"][0]
    r = client.patch(f"{institute['base']}/leads/{lead['id']}", headers=h, json={"stage": "qualified"})
    assert r.status_code == 200 and r.json()["stage"] == "qualified"
    client.post(f"{institute['base']}/leads/{lead['id']}/notes", headers=h, json={"body": "Wants evening batch"})
    detail = client.get(f"{institute['base']}/leads/{lead['id']}", headers=h).json()
    assert detail["notes"][0]["body"] == "Wants evening batch"
    assert client.get(f"{institute['base']}/leads?stage=qualified", headers=h).json()["total"] == 1
    csv = client.get(f"{institute['base']}/leads/export.csv", headers=h)
    assert csv.status_code == 200 and "+919876543210" in csv.text
    audit = client.get(f"{institute['base']}/audit-logs", headers=h).json()
    assert any(a["action"] == "lead.stage_changed" for a in audit)


def test_manual_lead_duplicate_detection(client, institute):
    h = institute["owner"]["h"]
    r = client.post(f"{institute['base']}/leads", headers=h, json={"name": "Arjun", "phone": "9123456780"})
    assert r.status_code == 201
    r = client.post(f"{institute['base']}/leads", headers=h, json={"name": "Arjun D", "phone": "+919123456780"})
    assert r.status_code == 409 and r.json()["detail"]["existing"]["id"]


def test_booking_flow_and_no_double_booking(client, institute):
    h = institute["owner"]["h"]
    start = datetime.now(timezone.utc) + timedelta(days=2)
    slot = client.post(f"{institute['base']}/slots", headers=h,
                       json={"kind": "demo", "starts_at": start.isoformat(),
                             "ends_at": (start + timedelta(hours=1)).isoformat(), "capacity": 1}).json()
    key = institute["widget_key"]
    t1 = widget_session(client, institute, phone="9000000001", name="A")
    t2 = widget_session(client, institute, phone="9000000002", name="B")
    slots = client.get(f"/api/v1/public/widget/{key}/slots", headers=ORIGIN).json()
    assert [s["id"] for s in slots] == [slot["id"]]

    r1 = client.post(f"/api/v1/public/widget/{key}/book", headers=ORIGIN, json={"session_token": t1, "slot_id": slot["id"]})
    assert r1.status_code == 200 and r1.json()["confirmed"] and "calendar.google.com" in r1.json()["calendar_link"]
    r2 = client.post(f"/api/v1/public/widget/{key}/book", headers=ORIGIN, json={"session_token": t2, "slot_id": slot["id"]})
    assert r2.status_code == 409 and r2.json()["detail"]["code"] == "slot_full"
    assert client.get(f"/api/v1/public/widget/{key}/slots", headers=ORIGIN).json() == []

    appts = client.get(f"{institute['base']}/appointments", headers=h).json()
    assert len(appts) == 1 and appts[0]["lead_name"] == "A"
    lead = client.get(f"{institute['base']}/leads/{appts[0]['lead_id']}", headers=h).json()
    assert lead["stage"] == "counselling_scheduled"
    # completing a demo advances the pipeline
    client.post(f"{institute['base']}/appointments/{appts[0]['id']}/status", headers=h, json={"status": "completed"})
    assert client.get(f"{institute['base']}/leads/{appts[0]['lead_id']}", headers=h).json()["stage"] == "demo_attended"


def test_concurrent_bookings_respect_capacity(client, institute, raw):
    """Fire 8 bookings at a capacity-3 slot in parallel; exactly 3 must succeed."""
    from concurrent.futures import ThreadPoolExecutor
    from app import db
    from app.services import booking

    start = datetime.now(timezone.utc) + timedelta(days=3)
    slot = client.post(f"{institute['base']}/slots", headers=institute["owner"]["h"],
                       json={"kind": "counselling", "starts_at": start.isoformat(),
                             "ends_at": (start + timedelta(minutes=30)).isoformat(), "capacity": 3}).json()
    lead_ids = [raw.execute("insert into leads (institute_id, name, phone) values (%s, %s, %s) returning id",
                            (institute["id"], f"L{i}", f"+91900000{i:04d}")).fetchone()[0] for i in range(8)]

    def attempt(lid):
        try:
            with db.tx() as conn:
                booking.book(conn, institute["id"], slot["id"], lid, "dashboard")
            return True
        except booking.BookingError:
            return False

    with ThreadPoolExecutor(8) as ex:
        results = list(ex.map(attempt, lead_ids))
    assert sum(results) == 3
    n = raw.execute("select count(*) from appointments where slot_id = %s and status = 'booked'", (slot["id"],)).fetchone()[0]
    assert n == 3


def test_overlapping_counsellor_slots_rejected(client, institute):
    h = institute["owner"]["h"]
    start = datetime.now(timezone.utc) + timedelta(days=4)
    body = {"kind": "counselling", "starts_at": start.isoformat(), "ends_at": (start + timedelta(hours=1)).isoformat(),
            "counsellor_id": str(institute["owner"]["id"])}
    assert client.post(f"{institute['base']}/slots", headers=h, json=body).status_code == 201
    body["starts_at"] = (start + timedelta(minutes=30)).isoformat()
    body["ends_at"] = (start + timedelta(minutes=90)).isoformat()
    assert client.post(f"{institute['base']}/slots", headers=h, json=body).status_code == 409


def test_human_handover_and_counsellor_reply(client, institute):
    key, h = institute["widget_key"], institute["owner"]["h"]
    token = widget_session(client, institute)
    r = widget_say(client, institute, token, "I want to talk to a counsellor please")
    assert r["handed_over"] and r["sender"] == "system"
    conv = client.get(f"{institute['base']}/conversations", headers=h).json()[0]
    assert conv["handler"] == "human" and conv["needs_human"]

    # while a human handles it the AI stays silent
    r = widget_say(client, institute, token, "What is the fee?")
    assert r["reply"] is None

    r = client.post(f"{institute['base']}/conversations/{conv['id']}/messages", headers=h,
                    json={"body": "Hi Riya, the Python course is ₹12,000. When can you visit?"})
    assert r.status_code == 201
    msgs = client.get(f"/api/v1/public/widget/{key}/messages", headers=ORIGIN, params={"session_token": token}).json()
    assert msgs["messages"][-1]["sender"] == "counsellor"

    client.post(f"{institute['base']}/conversations/{conv['id']}/release", headers=h)
    r = widget_say(client, institute, token, "What is the fee for Python?")
    assert r["sender"] == "ai"
    notes = client.get(f"{institute['base']}/notifications", headers=h).json()
    assert any(n["kind"] == "handover" for n in notes)


def test_counsellor_reply_pauses_automation(client, institute, raw):
    """Replying by hand must behave like a takeover: no bot follow-ups on top of a human conversation."""
    h = institute["owner"]["h"]
    token = widget_session(client, institute, consent=True)
    widget_say(client, institute, token, "Python fee?")
    lead_id = raw.execute("select id from leads where institute_id = %s", (institute["id"],)).fetchone()[0]
    assert raw.execute("select count(*) from followup_jobs where lead_id = %s and status = 'pending'",
                       (lead_id,)).fetchone()[0] == 4
    conv = client.get(f"{institute['base']}/conversations", headers=h).json()[0]
    assert client.post(f"{institute['base']}/conversations/{conv['id']}/messages", headers=h,
                       json={"body": "Hi, I'm from admissions."}).status_code == 201
    assigned, paused = raw.execute("select assigned_to, automation_paused from leads where id = %s", (lead_id,)).fetchone()
    assert assigned == institute["owner"]["id"] and paused is True
    assert raw.execute("select count(*) from followup_jobs where lead_id = %s and status = 'pending'",
                       (lead_id,)).fetchone()[0] == 0
    msgs = client.get(f"{institute['base']}/conversations/{conv['id']}/messages", headers=h).json()
    assert msgs["conversation"]["lead_name"] == "Riya Sen"


def test_consent_followups_and_opt_out(client, institute, raw):
    token = widget_session(client, institute, consent=True)
    lead_id = raw.execute("select id from leads where institute_id = %s", (institute["id"],)).fetchone()[0]
    jobs = raw.execute("select status from followup_jobs where lead_id = %s", (lead_id,)).fetchall()
    assert len(jobs) == 4 and all(j[0] == "pending" for j in jobs)

    r = widget_say(client, institute, token, "STOP")
    assert r["sender"] == "system" and "unsubscribed" in r["reply"]
    assert raw.execute("select consent_status from leads where id = %s", (lead_id,)).fetchone()[0] == "withdrawn"
    assert {j[0] for j in raw.execute("select status from followup_jobs where lead_id = %s", (lead_id,))} == {"cancelled"}
    actions = [r[0] for r in raw.execute("select action from consent_records where lead_id = %s order by created_at", (lead_id,))]
    assert actions == ["opt_in", "opt_out"]


def test_no_followups_without_consent(client, institute, raw):
    widget_session(client, institute, consent=False)
    assert raw.execute("select count(*) from followup_jobs j join leads l on l.id = j.lead_id "
                       "where l.institute_id = %s", (institute["id"],)).fetchone()[0] == 0


def test_analytics_reflect_real_records(client, institute):
    h = institute["owner"]["h"]
    token = widget_session(client, institute)
    widget_say(client, institute, token, "Python fee?")
    lead = client.get(f"{institute['base']}/leads", headers=h).json()["items"][0]
    client.patch(f"{institute['base']}/leads/{lead['id']}", headers=h, json={"stage": "admission_confirmed"})
    a = client.get(f"{institute['base']}/analytics/overview", headers=h).json()
    assert a["kpis"]["total_enquiries"] == 1 and a["kpis"]["admissions"] == 1
    assert a["kpis"]["conversion_rate"] == 100.0
    assert {f["stage"]: f["count"] for f in a["funnel"]}["admission_confirmed"] == 1
    assert a["sources"] == [{"source": "website", "n": 1}]


def test_payment_verification_activates_subscription(client, institute):
    h = institute["owner"]["h"]
    client.post(f"{institute['base']}/subscription/plan", headers=h, json={"plan": "starter"})
    pay = client.post(f"{institute['base']}/payments", headers=h,
                      json={"amount": 2499, "kind": "subscription", "method": "upi", "reference": "UPI123456789"}).json()
    assert client.post(f"{institute['base']}/payments", headers=h,
                       json={"amount": 2499, "kind": "subscription", "method": "upi",
                             "reference": "UPI123456789"}).status_code == 409
    assert client.get("/api/v1/admin/payments", headers=h).status_code == 403  # owner is not super admin

    admin = make_user(super_admin=True)
    assert client.post(f"/api/v1/admin/payments/{pay['id']}/verify", headers=admin["h"],
                       json={"approve": True}).status_code == 200
    sub = client.get(f"{institute['base']}/subscription", headers=h).json()["subscription"]
    assert sub["status"] == "active" and sub["current_period_end"] is not None
    assert sub["monthly_ai_reply_limit"] == 1500
    assert client.get(institute["base"], headers=h).json()["status"] == "active"
    ov = client.get("/api/v1/admin/overview", headers=admin["h"]).json()
    assert ov["paying_institutes"] >= 1


def test_suspended_institute_blocked(client, institute):
    admin = make_user(super_admin=True)
    client.post(f"/api/v1/admin/institutes/{institute['id']}/status", headers=admin["h"], json={"status": "suspended"})
    h = institute["owner"]["h"]
    assert client.get(f"{institute['base']}/leads", headers=h).status_code == 402
    assert client.get(f"{institute['base']}/subscription", headers=h).status_code == 200  # can still pay
    assert client.get(f"/api/v1/public/widget/{institute['widget_key']}/config", headers=ORIGIN).status_code == 403


def test_demo_request_and_honeypot(client, raw):
    r = client.post("/api/v1/public/demo-requests",
                    json={"name": "Sourav", "institute_name": "Dum Dum Coaching", "phone": "9830012345"})
    assert r.status_code == 201
    client.post("/api/v1/public/demo-requests",
                json={"name": "Bot", "institute_name": "Spam", "phone": "9830012345", "website": "http://spam"})
    names = [r[0] for r in raw.execute("select name from demo_requests")]
    assert "Sourav" in names and "Bot" not in names
