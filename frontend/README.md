# AdmitFlow AI — Frontend

Next.js 16 (App Router, TypeScript strict) + Tailwind v4 + shadcn/ui (Base UI) + Recharts + Supabase Auth.

```bash
cp .env.example .env.local   # fill Supabase URL/anon key and API URL
npm install
npm run dev                  # http://localhost:3000
npm run lint && npm run build
```

- `src/lib/api.ts` — the only API client; attaches the Supabase access token, turns FastAPI errors into toasts.
- `src/proxy.ts` — optimistic auth gate for `/app`, `/admin`, `/onboarding` (authorisation is enforced by the API).
- `src/components/app/` — shell, institute context, shared UI (PageHeader, EmptyState, StatCard, DataTable, ConfirmDialog, StageBadge), charts.
- Routes: `/` landing, `/privacy`, `/terms`, auth pages, `/onboarding`, `/app/*` institute workspace, `/admin` super admin.
