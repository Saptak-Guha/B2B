# Product requirements — AdmitFlow AI

## Problem

Kolkata coaching and training institutes get enquiries through website forms, WhatsApp, calls and walk-ins. Several things go wrong:

- **Missed timing.** Enquiries that arrive at night, on Sundays or at peak admission times go unanswered for hours, and students move on to whoever replies first.
- **Repetitive work.** Counsellors answer the same fee, batch and eligibility questions all day.
- **No tracking.** Follow-ups depend on memory, and nobody can say how many enquiries became admissions.

## Target customers

Coaching centres, computer training institutes, professional academies and skill development centres. These are typically owner-operated with 1–5 counsellors and get 100–2,000 enquiries a month. Kolkata comes first, then the rest of India.

## Users and needs

| Role | Needs |
|---|---|
| Super admin (founders) | Onboard and suspend institutes, verify manual payments, watch MRR and AI cost, read audit logs |
| Institute owner | Set up courses, fees, batches and the knowledge base; configure the AI; manage counsellors; see conversions; manage the subscription; export data |
| Counsellor | See assigned leads, reply and take over chats, update stages, schedule sessions, add notes |
| Student | Get accurate answers instantly in their own language, book a demo or counselling session, reach a human, opt out |

## MVP scope (built)

1. Authentication: register, login, forgot and reset password (Supabase), role-based redirects, onboarding wizard.
2. Multi-tenant institutes with owner and counsellor roles, a branch (more branches on Premium), and team invites.
3. Courses and batches, with CSV import.
4. Knowledge base: manual entry and CSV import, categories, offer expiry dates, and a "what the AI sees" test box.
5. AI assistant answering in five languages from institute data only, with structured output, handover, confidence flagging, quotas and token/cost metering.
6. Website widget: pre-chat lead capture with an explicit consent checkbox and an under-18 flag, chat, demo/counselling booking, talk to a human, opt-out, domain allow-list, rate limits.
7. CRM:
   - table and kanban views, search and filters
   - assignment with history, notes, consent records with evidence
   - follow-up timeline
   - CSV import and export, duplicate detection
   - right-to-erasure (deleting a lead's data on request)
8. Inbox: conversation list (those needing a human first), takeover and release, counsellor replies (WhatsApp 24-hour window enforced).
9. Appointments: single and bulk slots in Asia/Kolkata time, capacity, booking from the widget or dashboard, rescheduling, status changes that advance the pipeline, an "Add to Google Calendar" link, 24-hour reminders.
10. Follow-ups: configurable day-offset rules (Day 0/1/3/7 by default), consent-gated, stopped automatically, Meta template support.
11. WhatsApp Cloud API: webhook verification, signature check, duplicate protection, retries, delivery statuses, sending, templates, plan gating.
12. Analytics from real records:
    - KPIs: total enquiries, new leads, qualified leads, demo bookings, confirmed admissions, conversion rate, average response time, pending follow-ups, AI-handled vs human-handled conversations
    - admission funnel, daily and monthly charts, lead sources, course popularity
    - recent conversations, upcoming appointments
13. Subscriptions: three plans, a 14-day trial, usage and overage, manual UPI/bank payment submission and super-admin verification.
14. Super admin console: overview, institutes, payments, usage and cost, audit logs, demo requests, platform settings.
15. Landing page with a demo request form, a privacy policy and terms (templates, to be reviewed by a lawyer).
16. Privacy: full data export, institute deletion, per-institute data retention, audit logs.

## Excluded from MVP (Phase 5)

- Razorpay and self-service subscriptions (payments are verified manually for now)
- PDF and website ingestion into the knowledge base
- Two-way Google Calendar sync (only an add-to-calendar link for now)
- Branch-level permissions and reporting across branches
- Embedded Meta signup (institutes currently paste their phone number ID and access token)
- SMS channel, voice, referral programme, advanced report builder

## Success metrics

| Metric | Target |
|---|---|
| Median first response time | Under 10 seconds for AI-handled enquiries |
| Enquiry → counselling or demo booking | Up 20% compared with the institute's baseline |
| Conversations handled without a human | Over 60% |
| Paying institutes at day 90 | 10 |
| Paying institutes for ₹1 lakh/month operating profit | About 28 at an average of ₹4,000 a month |

## Non-negotiables

- The AI never invents fees, discounts, placement guarantees or slots.
- No booking is confirmed without a successful database transaction.
- No automated marketing message without recorded consent.
- No data visible across tenants.
- Demo data is always labelled as demo.
