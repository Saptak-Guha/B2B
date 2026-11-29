# System architecture

## Overview

```mermaid
flowchart LR
  subgraph Clients
    S[Student browser<br/>institute website + widget.js]
    W[Student WhatsApp]
    D[Owner / counsellor<br/>Next.js dashboard]
    A[Super admin]
  end
  subgraph VPS["Single VPS (Docker Compose)"]
    C[Caddy<br/>auto-HTTPS]
    N[Next.js web]
    F[FastAPI API<br/>+ background worker thread]
  end
  subgraph Supabase
    AU[Supabase Auth]
    PG[(Postgres + RLS<br/>pg_trgm, btree_gist, pgvector)]
  end
  META[Meta WhatsApp Cloud API]
  LLM[Gemini / OpenAI]
  RS[Resend email]

  S -- public widget API --> C
  D --> C
  A --> C
  C --> N
  C --> F
  D -. login .-> AU
  F -- verify JWT (JWKS / HS256) --> AU
  F -- psycopg pool --> PG
  W --> META -- signed webhook --> F
  F -- send / templates --> META
  F -- JSON-mode chat --> LLM
  F --> RS
```

**Design choices**

- **A modular monolith, not microservices.** One FastAPI process holds the API, the AI engine and a background worker thread. The worker claims rows with `FOR UPDATE SKIP LOCKED`, so a second API instance can be added later without any changes.
- **The backend is the only writer.** The frontend uses Supabase only for login. All reads and writes go through the API with the user's access token.
- **Tenancy is checked twice.**
  - First, the API: every tenant route runs `require_member()`, which looks up the caller's membership of `{institute_id}` in the database.
  - Second, row-level security: if someone uses the Supabase anon or authenticated key against PostgREST directly, the policies still only show them their own institute's rows, and they cannot write at all.
- **Rules run before the AI.** Duplicate messages, opt-out and opt-in, requests for a human, an AI-handled vs human-handled conversation, and quota checks are all plain code that runs before any LLM call. The database transaction is not held open during the LLM call.
- **Retrieval needs no extra services.** The structured course catalogue is always included. Knowledge-base chunks are found with Postgres full-text plus trigram search. pgvector semantic search is optional (`AI_EMBEDDINGS=true`). There is no separate vector database.
- **The AI cannot take actions.** The model returns a JSON object with a reply, language, intent, whitelisted lead fields, an action from `none`, `offer_booking` or `handover`, and a confidence score. Bookings only happen through the deterministic booking API, so the AI cannot "confirm" a slot.

## Repository structure

```
.
├── backend/
│   ├── app/
│   │   ├── main.py            # app, middleware (CORS, security headers), routers, lifespan
│   │   ├── config.py          # env settings (pydantic-settings)
│   │   ├── db.py              # psycopg pool + tx()/one()/all_()/run() helpers
│   │   ├── auth.py            # Supabase JWT verification, require_member / require_super_admin
│   │   ├── security.py        # rate limiter, Fernet, Meta signature, phone normalisation, widget tokens
│   │   ├── plans.py           # Starter / Growth / Premium definitions
│   │   ├── worker.py          # follow-ups, reminders, webhook retries, data retention
│   │   ├── ai/
│   │   │   ├── engine.py      # conversation pipeline (3 phases)
│   │   │   ├── providers.py   # Gemini / OpenAI / mock over HTTPS
│   │   │   ├── prompt.py      # system prompt + JSON contract
│   │   │   ├── retrieval.py   # catalogue, FTS/trigram, optional pgvector
│   │   │   └── language.py    # language detection, opt-out / human intent, localised replies
│   │   ├── services/          # booking, followups, whatsapp, activity (audit/notify/usage/email)
│   │   └── routers/           # institutes, catalog, leads, conversations, scheduling, analytics,
│   │                          # account (team/billing/integrations), public (widget/webhook), admin
│   ├── static/widget.js       # embeddable chat widget
│   ├── scripts/               # migrate.py, seed_demo.py
│   ├── tests/                 # pytest integration + unit tests
│   └── Dockerfile
├── frontend/                  # Next.js app (landing, auth, onboarding, /app dashboard, /admin)
├── supabase/
│   ├── migrations/            # schema + RLS
│   └── local_stub.sql         # auth stand-in for plain Postgres (tests/offline only)
├── deploy/                    # docker-compose.yml, Caddyfile, backup.sh
├── docs/
└── .github/workflows/ci.yml
```

## Entity relationship diagram

```mermaid
erDiagram
  auth_users ||--|| profiles : "1:1 (trigger)"
  institutes ||--o{ institute_members : has
  profiles ||--o{ institute_members : "member of"
  institutes ||--o{ branches : has
  institutes ||--o{ courses : offers
  courses ||--o{ batches : runs
  institutes ||--o{ knowledge_documents : owns
  knowledge_documents ||--o{ knowledge_chunks : "split into"
  institutes ||--o{ leads : captures
  courses |o--o{ leads : "interested in"
  profiles |o--o{ leads : "assigned to"
  leads ||--o{ lead_notes : has
  leads ||--o{ lead_assignments : history
  leads ||--o{ consent_records : "opt-in/out log"
  leads |o--o{ conversations : has
  conversations ||--o{ messages : contains
  institutes ||--o{ availability_slots : publishes
  profiles |o--o{ availability_slots : "counsellor"
  availability_slots ||--o{ appointments : "booked in"
  leads ||--o{ appointments : books
  institutes ||--o{ followup_rules : configures
  followup_rules ||--o{ followup_jobs : schedules
  leads ||--o{ followup_jobs : receives
  institutes ||--|| subscriptions : has
  subscriptions ||--o{ payments : "paid by"
  institutes ||--o{ usage_logs : meters
  institutes ||--o{ institute_integrations : "WhatsApp etc."
  institutes |o--o{ webhook_events : routes
  institutes ||--o{ notifications : receives
  institutes |o--o{ audit_logs : records
```

Platform-level tables: `demo_requests` (landing-page form), `platform_settings`, `schema_migrations`.

### Integrity rules enforced by the database

| Rule | Mechanism |
|---|---|
| One lead per phone number per institute | Partial unique index `leads(institute_id, phone)` |
| A counsellor can't have overlapping slots | `EXCLUDE USING gist (counsellor_id =, tstzrange &&)` |
| A lead can't be booked into the same slot twice | Partial unique index `appointments(slot_id, lead_id) WHERE status='booked'` |
| A slot can't be booked past its capacity | `SELECT … FOR UPDATE` on the slot, then a count check, in one transaction (tested with 8 concurrent bookings) |
| A webhook is processed once even if Meta re-sends it | `webhook_events(provider, event_id)` unique (event id = SHA-256 of the body); `messages.provider_message_id` unique |
| A follow-up step is scheduled once per lead | `followup_jobs(lead_id, rule_id)` unique |
| A payment reference is used once | `payments(method, reference)` unique |
| A WhatsApp number belongs to one institute | Unique index on `config->>'phone_number_id'` |

## Conversation pipeline (`ai/engine.py`)

1. **Phase 1 (one transaction):**
   - Upsert the conversation.
   - Store the inbound message. A repeated `wamid` means a duplicate, so stop here.
   - Then the rules, in order:
     - **opt-out:** record consent, cancel pending follow-ups, reply in the student's language
     - **opt-in**
     - **conversation already handled by a human:** notify the counsellor, no AI reply
     - **student asks for a human:** hand over
     - **monthly AI quota used up, or account suspended:** hand over
   - Load the course catalogue, matching knowledge chunks and the last 10 messages.
2. **Phase 2 (no transaction):** build the system prompt (the founders' prompt word for word, plus context in `<courses>`/`<knowledge>` tags marked as data) and call the LLM in JSON mode. If the provider fails or returns bad JSON, send a fallback reply and hand the conversation to a human.
3. **Phase 3 (one transaction):**
   - Log token usage and cost.
   - Fill in missing lead details from the allowed fields only, with validation, never overwriting.
   - Store the reply.
   - If the AI asked for a handover or its confidence is below 0.4, flag the conversation for a counsellor.

## Follow-up rules

A follow-up job is only sent when all of these hold:

- the lead has `consent_status = 'granted'`
- the stage is not `admission_confirmed` or `lost`
- automation is not paused
- the lead is not a minor without guardian consent
- the institute is active

For WhatsApp there is one more check. Free-text messages are only sent within 24 hours of the student's last message. Outside that window, the rule needs an approved Meta template, otherwise the job is skipped and the reason is recorded.
