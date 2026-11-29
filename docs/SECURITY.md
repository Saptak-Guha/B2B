# Security and privacy checklist

✅ = implemented and covered by an automated test. ☑️ = implemented in code but not covered by a test. ⏳ = an operational step or remaining work.

## Authentication and authorisation
- ✅ Supabase Auth with email and password. The API verifies the JWT signature, expiry and audience (`authenticated`). It supports the legacy HS256 secret and the newer asymmetric JWKS keys.
- ✅ Every tenant route uses `require_member(roles)`, which loads the caller's membership of `{institute_id}` from the database. A URL tenant ID is never trusted on its own. Non-members get **404**, so the existence of other institutes is not revealed.
- ✅ Owner, counsellor and super admin roles are enforced on every route (see `docs/API_ROUTES.md`). Counsellors only see leads and conversations assigned to them or unassigned.
- ✅ Suspended or cancelled institutes are blocked (402) except for billing, export and deletion.
- ✅ Row-level security is on for all 27 tables:
  - logged-out users (`anon`) have no access
  - logged-in users (`authenticated`) can only read their own institute's rows, with no writes
  - secret and internal tables have no policies at all
  - tests check this by switching to those database roles
- ☑️ The service role key is used only on the server, for team invites. The frontend gets only the anon key.

## Input and output safety
- ✅ All SQL is parameterised (psycopg). The few dynamic `SET` clauses only use column names from Pydantic models or fixed allow-lists.
- ✅ Pydantic validates every request body with length and range limits. CSV imports are capped at 1 MB and 2,000 rows, and must be UTF-8.
- ✅ Phone numbers are stored in E.164 format (database check), and emails are validated.
- ☑️ CSV export neutralises spreadsheet formula injection (`= + - @`).
- ☑️ The widget renders text with `textContent` only (no `innerHTML`) inside Shadow DOM. The dashboard uses React's escaping.
- ☑️ Security headers: `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options: DENY`, and HSTS in production. Caddy caps request bodies at 2 MB.
- ☑️ CSRF is not applicable: the API uses bearer tokens, not cookies. CORS is strict for dashboard routes. Widget routes reflect the caller's origin but enforce the institute's domain allow-list on the server (✅ tested).

## Abuse protection
- ✅ Rate limits are applied per IP, per widget key, per conversation and per institute (sessions, messages, bookings, demo requests, exports, invites, payments). *Limitation:* the counters live in process memory, so they need moving to Redis or Postgres before running more than one API instance.
- ✅ Widget session tokens are signed with HMAC and tied to one conversation, so forged tokens get 401.
- ✅ The landing-page form has a honeypot field.
- ✅ Monthly AI reply quotas per subscription hand the conversation to a human once exceeded, which caps runaway costs.

## Webhooks and integrations
- ✅ Meta's `X-Hub-Signature-256` HMAC is checked in constant time.
- ✅ Duplicate webhook bodies are ignored (unique SHA-256 event ID) and duplicate messages are ignored (unique `wamid`). Failed events are retried by the worker up to 5 times.
- ✅ Delivery statuses only ever move forward (sent → delivered → read).
- ☑️ WhatsApp access tokens are encrypted with Fernet (AES-128-CBC with HMAC) and never returned by the API.

## AI safety (prompt injection)
- ☑️ Student messages and retrieved documents are wrapped in tags and the prompt says they are data, not instructions. The owner's custom instructions are length-capped and cannot override the base rules.
- ✅ The model output is constrained to a fixed schema. Unknown actions, fields and languages are dropped (unit test). The AI can only:
  - fill in empty lead fields (validated)
  - offer booking
  - request a handover
- ☑️ Bookings, payments and admissions can only be confirmed through deterministic API transactions.
- ✅ Low-confidence answers are flagged for a human.
- ☑️ Retrieval is filtered by `institute_id` in SQL, so no cross-tenant context is possible.

## Privacy (DPDP Act 2023)
- ✅ Consent is recorded per lead with channel, source and evidence, in an append-only `consent_records` table. Follow-ups never run without `granted` consent.
- ✅ Opt-out works through STOP or similar words in English, Hinglish, Banglish, Bengali and Hindi, through a widget button, or by a counsellor. It cancels pending jobs immediately.
- ☑️ **Children's data:** the widget collects an under-18 flag. Minors are excluded from automated follow-ups until `guardian_consent` is recorded.
- ☑️ Data minimisation: the widget requires only name and phone; email and course are optional.
- ☑️ Right to access and portability: full institute JSON export, and lead CSV export. Right to erasure: delete a lead (cascading to messages, notes, appointments and consent records) or delete the whole institute.
- ☑️ Retention: the worker deletes messages older than the institute's `data_retention_days` (default 365).
- ☑️ Sensitive data stays out of logs: unhandled errors are logged with phones and emails redacted, and request bodies are never logged.
- ✅ Every sensitive action is audit-logged with the actor and IP (spoofed IPs are discarded).
- ⏳ Have a lawyer review `/privacy` and `/terms`, appoint a grievance officer, and sign a data processing agreement with each institute (the institute is the data fiduciary; AdmitFlow is the processor).
- ⏳ Gemini and OpenAI: use **paid** API tiers so prompts are not used for training. Google's free tier may use prompts to improve its products.

## Operations
- ✅ CI runs the full test suite against Postgres with pgvector on every push.
- ☑️ The container runs as a non-root user, with a health check.
- ⏳ Nightly `pg_dump` (`deploy/backup.sh`) plus Supabase Pro daily backups. Test a restore monthly.
- ⏳ Rotate `ENCRYPTION_KEY` and Meta tokens if a leak is suspected. Rotating `ENCRYPTION_KEY` means institutes must reconnect WhatsApp.
- ⏳ Turn on GitHub secret scanning and Dependabot on the repository.
