"""Create a clearly-labelled DEMO institute for sales demos.

    cd backend && python -m scripts.seed_demo --owner-email owner@example.com [--counsellor-email c@example.com]

The owner (and counsellor) must already have signed up once so their profile exists.
Demo leads use source='other' and are named 'Demo · …' so they are never mistaken for real data.
"""
import argparse
import random
import sys
from datetime import datetime, timedelta, timezone

from app import db
from app.ai import retrieval
from app.plans import PLANS
from app.services import followups

COURSES = [
    ("Python Programming", "3 months", 12000, "Class 10 pass. No prior coding needed.", "hybrid",
     "Core Python, OOP, files, APIs and a capstone project.",
     [("Evening batch", "Mon/Wed/Fri 6-8 PM"), ("Weekend batch", "Sat/Sun 10 AM-1 PM")]),
    ("Full Stack Web Development", "6 months", 35000, "Class 12 pass or currently in college.", "offline",
     "HTML, CSS, JavaScript, React, Node.js, databases, deployment.", [("Morning batch", "Mon-Fri 10 AM-12 PM")]),
    ("Tally Prime with GST", "2 months", 6500, "Class 10 pass. Commerce background helpful.", "offline",
     "Accounting fundamentals, GST returns, payroll in Tally Prime.", [("Afternoon batch", "Tue/Thu/Sat 2-4 PM")]),
    ("Data Analytics with Excel and Power BI", "3 months", 15000, "Graduate or final-year student.", "online",
     "Advanced Excel, SQL basics, Power BI dashboards.", [("Online evening", "Mon/Wed 8-9:30 PM")]),
]
KNOWLEDGE = [
    ("Admission process", "admission",
     "1. Fill the enquiry form or chat with us.\n2. Attend a free demo class or counselling session.\n"
     "3. Submit a photo ID and last marksheet.\n4. Pay the registration fee of Rs 1,000 (adjusted in course fee)."),
    ("Refund policy", "refund",
     "Full refund if you withdraw within 7 days of the batch start. No refund after 7 days. "
     "Registration fee is non-refundable."),
    ("Installments", "fees", "Course fees above Rs 10,000 can be paid in 2 or 3 monthly installments at no extra cost."),
    ("Certificates and placements", "faq",
     "Students receive an institute course-completion certificate after passing the final project. "
     "We do not guarantee placements, but we provide interview preparation sessions."),
    ("Location and timings", "contact", "Office: Lake Town, Kolkata 700089. Open Monday-Saturday 10 AM to 8 PM."),
]
STAGES = ["new_enquiry", "contacted", "qualified", "counselling_scheduled", "demo_attended",
          "admission_pending", "admission_confirmed", "lost"]
NAMES = ["Riya", "Arjun", "Sneha", "Rahul", "Priya", "Sourav", "Ananya", "Kunal", "Debolina", "Imran", "Tania", "Vikram"]


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--owner-email", help="omit to create an owner-less demo institute for the landing-page widget")
    ap.add_argument("--counsellor-email")
    a = ap.parse_args()
    with db.tx() as conn:
        owner = {"id": None}
        if a.owner_email:
            owner = db.one("select id from profiles where lower(email) = lower(%s)", (a.owner_email,), conn)
            if not owner:
                sys.exit("Owner has no profile yet - sign up in the app first.")
        inst = db.one(
            "insert into institutes (name, slug, contact_phone, contact_email, address, languages, status, "
            "onboarding_completed, business_hours) values (%s,%s,%s,%s,%s,%s,'active',true,%s) returning *",
            ("[DEMO] Lake Town Tech Academy", f"demo-lake-town-{random.randint(1000, 9999)}", "+919830000000",
             "admissions@example.com", "Lake Town, Kolkata 700089", ["en", "bn", "hi", "hinglish", "banglish"],
             db.Jsonb({"mon-sat": "10:00-20:00"})), conn)
        if owner["id"]:
            db.run("insert into institute_members (institute_id, user_id, role) values (%s,%s,'owner')",
                   (inst["id"], owner["id"]), conn)
        counsellor_id = None
        if a.counsellor_email:
            c = db.one("select id from profiles where lower(email) = lower(%s)", (a.counsellor_email,), conn)
            if c:
                counsellor_id = c["id"]
                db.run("insert into institute_members (institute_id, user_id, role) values (%s,%s,'counsellor')",
                       (inst["id"], counsellor_id), conn)
        p = PLANS["growth"]
        db.run("insert into subscriptions (institute_id, plan, status, monthly_price, setup_fee, monthly_ai_reply_limit, "
               "monthly_wa_message_limit, current_period_start, current_period_end) "
               "values (%s,'growth','active',%s,%s,%s,%s,current_date,current_date + 30)",
               (inst["id"], p["monthly_price"], p["setup_fee"], p["monthly_ai_reply_limit"],
                p["monthly_wa_message_limit"]), conn)
        followups.install_default_rules(conn, inst["id"])
        course_ids = []
        for name, dur, fee, elig, mode, desc, batches in COURSES:
            c = db.one("insert into courses (institute_id, name, duration, fee_amount, eligibility, mode, description) "
                       "values (%s,%s,%s,%s,%s,%s,%s) returning id", (inst["id"], name, dur, fee, elig, mode, desc), conn)
            course_ids.append(c["id"])
            for bname, sched in batches:
                db.run("insert into batches (institute_id, course_id, name, schedule, start_date, seats_total, "
                       "seats_available) values (%s,%s,%s,%s,current_date + 14,30,%s)",
                       (inst["id"], c["id"], bname, sched, random.randint(5, 25)), conn)
        for title, cat, content in KNOWLEDGE:
            d = db.one("insert into knowledge_documents (institute_id, title, category, content, created_by) "
                       "values (%s,%s,%s,%s,%s) returning id", (inst["id"], title, cat, content, owner["id"]), conn)
            retrieval.reindex_document(conn, inst["id"], d["id"], title, content)
        now = datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0)
        for day in range(1, 8):
            # UTC hours 5/11/12 = 10:30 / 16:30 / 17:30 IST
            for hour, kind, cap in ((5, "demo", 10), (11, "counselling", 1), (12, "counselling", 1)):
                start = (now + timedelta(days=day)).replace(hour=hour)
                db.run("insert into availability_slots (institute_id, counsellor_id, kind, starts_at, ends_at, capacity) "
                       "values (%s,%s,%s,%s,%s,%s)",
                       (inst["id"], counsellor_id if kind == "counselling" else None, kind, start,
                        start + timedelta(minutes=45 if kind == "counselling" else 60), cap), conn)
        for i, n in enumerate(NAMES):
            created = now - timedelta(days=random.randint(0, 28), hours=random.randint(0, 20))
            db.run("insert into leads (institute_id, name, phone, source, stage, interested_course_id, preferred_language, "
                   "created_at, last_interaction_at, first_response_seconds, assigned_to) "
                   "values (%s,%s,%s,'other',%s,%s,%s,%s,%s,%s,%s)",
                   (inst["id"], f"Demo · {n}", f"+9190000{i:05d}", random.choice(STAGES), random.choice(course_ids),
                    random.choice(["en", "bn", "hinglish", "banglish"]), created, created, random.randint(5, 600),
                    counsellor_id if i % 3 == 0 else None), conn)
    print(f"Demo institute created: {inst['name']} ({inst['id']})")
    print(f"Widget key: {inst['widget_key']}")


if __name__ == "__main__":
    try:
        main()
    finally:
        db.close_pool()
