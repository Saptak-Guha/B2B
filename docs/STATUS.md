# Status: progress, test results, known limitations

Last verified: 28 Nov 2026.

## How it was verified

| Check | Result |
|---|---|
| Backend tests (`pytest`) against real Postgres with the real migrations | **31 / 31 pass** |
| Frontend `tsc --noEmit`, `eslint`, `next build` | **Pass.** 24 routes, standalone server output |
| Supabase project `admitflow-ai` (Mumbai, free plan) | 4 migrations applied, 27 tables with RLS. The security advisor's warnings are fixed except the known items listed below |
| Live end-to-end run in Chrome against Supabase | Landing page → demo request form → widget pre-chat (consent) → AI answers from the course catalogue and knowledge base → slot booking → human handover → AI stays silent. Confirmed in the database: lead stage, consent record, follow-up jobs, booking (IST), messages, notifications, metered usage |
| Logged-in dashboard, end to end (local stack + `scripts/dev_auth_stub.py`) | Owner registration → 6-step onboarding → courses, knowledge, team → 8 simulated students → Overview KPIs, Leads table + pipeline stage moves, Conversations reply, Appointments, Courses, Knowledge, Automations, Analytics, Integrations, Team, Subscription, Settings → manual UPI payment → super admin verifies in `/admin` → plan Active, audit trail complete. Counsellor role and the phone layout (drawer, KPI grid, lead table) checked |
| Mobile (375 × 812, emulated phone) | No horizontal overflow on `/`, `/login`, `/register`, `/forgot-password`, `/privacy`. The mobile menu works. The widget is full-screen with Send visible |

**Bugs found and fixed during verification:**
- a spoofed `X-Forwarded-For` header crashed the audit log
- the duplicate-lead 409 response failed to serialise UUIDs
- the widget panel was visible on page load
- the widget's reply and slot list rendered in the wrong order
- the floating chat button covered Send on phones
- iOS zoomed in on the chat input
- there was no landing-page menu on phones
- the admin "All payments" filter returned nothing
- `frontend/.env.example` was git-ignored
- there was no frontend Dockerfile
- the mock AI dropped the first knowledge chunk
- **all three header dropdowns crashed** (institute switcher, notifications, user menu/sign-out): a Base UI label outside a menu group
- the inbox header showed "Visitor" instead of the student's name
- **a counsellor replying by hand didn't pause automated follow-ups** (only "Take over" did); now both share one code path, with a regression test

## MVP acceptance criteria

| Criterion | Status |
|---|---|
| An owner can register and configure an institute | ✅ Verified in the browser (local auth stand-in) |
| An owner can add real course information | ✅ API tested. UI built |
| A student can use the website chatbot | ✅ Verified in the browser |
| The AI answers from approved course information | ✅ Verified (mock provider). A real Gemini or OpenAI key still needs a live test |
| Student enquiries appear in the CRM | ✅ Verified in the browser |
| Counsellors can update lead stages | ✅ Verified in the browser and tested, including counsellor visibility rules |
| Students can book available demo slots | ✅ Verified in the browser, plus a concurrency test |
| Owners can view real enquiry analytics | ✅ Verified in the browser: KPIs match the simulated activity exactly |
| Human handover works | ✅ Verified in the browser and tested |
| Separate institutes can't access each other's data | ✅ Tested through the API (404s) and through direct database roles (RLS) |
| The application can be deployed | ✅ Docker images and compose file written, standalone build verified. **Not deployed to a server yet** |
| Critical automated tests pass | ✅ |
| WhatsApp sandbox integration tested | ⚠️ Webhook verification, signatures, duplicate handling, statuses, 24-hour window and templates are tested with mocked Meta calls. **A live sandbox test needs a Meta app** (see docs/DEPLOYMENT.md §4) |

## Needs you (blocked on accounts or credentials)

1. **Optional: try real Supabase sign-up yourself.** The whole logged-in app was verified against a local Supabase Auth stand-in (`backend/scripts/dev_auth_stub.py`). One check is left: a real Supabase sign-up, which only you can do because it needs your own password.
2. **AI key.** Put `GEMINI_API_KEY` (paid tier) in `backend/.env` and set `AI_PROVIDER=gemini`. Until then, replies come from the labelled `[MOCK AI]`.
3. **Supabase Auth settings** (dashboard): set the Site URL and redirect URLs to your domain, and add custom SMTP for production email volumes.
4. **`SUPABASE_SERVICE_ROLE_KEY`** in `backend/.env`, needed for team invites. Without it, invites return a clear 503.
5. **Meta developer app** for the WhatsApp sandbox: `WA_APP_SECRET`, `WA_VERIFY_TOKEN`, and a public HTTPS URL for the webhook (the deployed API, or a tunnel).
6. **VPS and domain** for production. See docs/DEPLOYMENT.md.

## Known limitations and remaining work

- Rate limits are kept in memory per process. Move them to Redis or Postgres before running more than one API instance.
- Supabase security advisor leftovers:
  - `pg_trgm`, `btree_gist` and `vector` are installed in the `public` schema (a WARN). Moving them later needs schema-qualified operator classes.
  - Eight server-only tables have RLS with no policies (an INFO). This is intentional.
- Google Calendar: only an "Add to Google Calendar" link. Two-way OAuth sync is not built.
- Payments are verified manually. Razorpay, GST invoicing and automatic renewal reminders are Phase 5.
- Knowledge base: manual entry and CSV only. PDF and website import are Phase 5.
- WhatsApp onboarding is manual (phone number ID and token). Meta Embedded Signup is Phase 5.
- No multi-branch reporting or branch-level permissions. Branches can be created, on Premium only.
- The lead kanban loads at most 500 leads. Paging is needed beyond that.
- Landing-page prices are copied by hand from `backend/app/plans.py`, so the two must be kept in sync.
- The privacy and terms pages are templates and need a lawyer's review.
- The design follows the "Teal & Saffron" palette (primary `#0F766E`, accent saffron) at the founders' request. This replaces the original brief's indigo `#4F46E5`. Colours are tokens in `frontend/src/app/globals.css`.

## Progress checklist by phase

- [x] **Phase 1:** architecture, repository, schema, auth, tenant isolation, onboarding, basic dashboard
- [x] **Phase 2:** courses, knowledge base, AI engine, website widget, lead capture, CRM pipeline
- [x] **Phase 3:** booking, handover, inbox, follow-ups, analytics, WhatsApp integration (mock-tested)
- [~] **Phase 4:** security tests ✅, integration tests ✅, responsive UI ✅, landing page ✅, deployment config ✅, docs ✅, demo seed ✅. Still to do: deploy to a VPS, live WhatsApp sandbox test
- [ ] **Phase 5:** after customer validation (see the limitations above)
