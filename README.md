# AdmitFlow AI

**Never Miss a Potential Admission Again.**

AdmitFlow AI is a multi-tenant B2B SaaS for coaching centres, computer training institutes and skill academies. It gives each institute:

- an AI admission assistant on its website and WhatsApp that answers in English, Bengali, Hindi, Hinglish and Banglish, using only the institute's own approved information
- a lead CRM
- demo and counselling booking
- follow-ups that are only sent with the student's consent
- human takeover of AI conversations
- admission analytics

| Part | Tech | Folder |
|---|---|---|
| API, AI engine, background worker | Python 3.12, FastAPI, psycopg 3 | `backend/` |
| Dashboard, landing page, super admin | Next.js (App Router), TypeScript, Tailwind, shadcn/ui, Recharts | `frontend/` |
| Database, auth | Supabase Postgres + Supabase Auth, row-level security | `supabase/migrations/` |
| Embeddable chat widget | Vanilla JS in Shadow DOM, about 15 KB | `backend/static/widget.js` |
| Deployment | Docker Compose + Caddy on one VPS | `deploy/` |

## Documentation

| Doc | Contents |
|---|---|
| [docs/PRD.md](docs/PRD.md) | Product requirements, MVP scope, what is excluded |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | System architecture, repo structure, ER diagram, key flows |
| [docs/API_ROUTES.md](docs/API_ROUTES.md) | Every endpoint with its required role (generated from code) |
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) | Production deployment, WhatsApp setup, backups |
| [docs/SECURITY.md](docs/SECURITY.md) | Security & privacy checklist (DPDP) |
| [docs/COSTS.md](docs/COSTS.md) | Infrastructure cost estimate for 5–100 institutes |
| [docs/CUSTOMER_ONBOARDING.md](docs/CUSTOMER_ONBOARDING.md) | Guide for onboarding a paying institute |
| [docs/DEMO_GUIDE.md](docs/DEMO_GUIDE.md) | Script for a sales demo |
| [docs/STATUS.md](docs/STATUS.md) | Progress checklist, test results, known limitations, remaining work |

## Local development

Prerequisites: Python 3.12+, Node 20+, a Postgres 15+ database (a free Supabase project is easiest).

### 1. Database

**Option A — Supabase (recommended):**
1. Create a project at supabase.com and choose the Mumbai region.
2. In the SQL editor, run `supabase/migrations/*.sql` in order. Alternatively, run `python backend/scripts/migrate.py` with `DATABASE_URL` set.

**Option B — plain local Postgres (offline):**
1. Run `supabase/local_stub.sql` first. It creates a stand-in for Supabase's `auth` schema.
2. Run the migrations.
3. Logging in won't work in this mode, but the backend tests and the widget do.

### 2. Backend

```bash
cd backend
python -m venv .venv && . .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -r requirements-dev.txt
cp .env.example .env                                  # fill in DATABASE_URL, SUPABASE_*, ENCRYPTION_KEY, GEMINI_API_KEY
uvicorn app.main:app --reload                         # http://localhost:8000/docs
```

Set `AI_PROVIDER=mock` to develop without an AI key. Every reply from this deterministic mock starts with `[MOCK AI]`, and the server refuses to start with it when `ENV=production`.

### 3. Frontend

```bash
cd frontend
cp .env.example .env.local      # NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, NEXT_PUBLIC_API_URL
npm install
npm run dev                     # http://localhost:3000
```

### 4. Demo data (optional)

Sign up once in the app, then run:

```bash
cd backend && python -m scripts.seed_demo --owner-email you@example.com
```

This creates **[DEMO] Lake Town Tech Academy** with courses, batches, a knowledge base, appointment slots and 12 sample leads. Every sample lead is named `Demo · …`.

To make yourself super admin, run this SQL:

```sql
update profiles set is_super_admin = true where email = 'you@example.com';
```

### 5. Tests

The backend suite runs against a real Postgres with the real migrations. It covers:

- tenant isolation, through the API and through RLS directly
- the full chatbot-to-CRM journey
- concurrent booking
- WhatsApp webhook signature checks and duplicate-event handling
- consent and opt-out
- human handover
- payment activation

```bash
cd backend
TEST_DATABASE_ADMIN_URL=postgresql://postgres:postgres@localhost:5432/postgres python -m pytest
```

The test run creates and drops a database called `admitflow_test` on that server. CI runs the same tests against `pgvector/pgvector:pg16` (see `.github/workflows/ci.yml`).

## Installing the widget on an institute's site

The snippet is shown under Dashboard → Integrations:

```html
<script src="https://api.yourdomain.in/widget.js" data-key="pk_…" async></script>
```

Before it will load, the institute's website domain must be added under **Allowed domains**.
