# Deployment

The recommended setup costs ₹500–900 a month at launch and is fine for commercial use:

- **Supabase** for Postgres and Auth. The free tier allows commercial use; move to Pro once you need daily backups, more than 500 MB, or no pausing.
- **One small VPS** (2 vCPU / 4 GB RAM; Hetzner CX22, a DigitalOcean Bangalore droplet, or similar) running Docker Compose with Caddy (automatic HTTPS), the Next.js app and the FastAPI app.
- **A domain**, e.g. `admitflow.in`, with A records for `@`, `www` and `api` pointing at the VPS.

> Don't host the dashboard on Vercel's **Hobby** plan. Its terms don't allow commercial use. Use the VPS, Vercel Pro, or another host whose terms allow commercial use.

## 1. Supabase

1. Create a project in the `ap-south-1` (Mumbai) region.
2. Apply the migrations by running `supabase/migrations/*.sql` in order in the SQL editor, or from your machine:
   ```bash
   DATABASE_URL="postgresql://postgres.<ref>:<pw>@aws-0-ap-south-1.pooler.supabase.com:5432/postgres" python backend/scripts/migrate.py
   ```
   Use the **Session pooler** URI on port 5432. The app also works with the transaction pooler on 6543 because prepared statements are disabled.
   Then create the backend's own database login, so the API never uses the master `postgres` password. Run this in the SQL editor, replacing the password:
   ```sql
   create role admitflow_api login bypassrls password '<long-random-password>';
   grant usage on schema public, extensions to admitflow_api;
   grant select, insert, update, delete on all tables in schema public to admitflow_api;
   grant usage, select on all sequences in schema public to admitflow_api;
   grant execute on all functions in schema public, extensions to admitflow_api;
   alter default privileges in schema public grant select, insert, update, delete on tables to admitflow_api;
   alter role admitflow_api set search_path = public, extensions;
   ```
   `DATABASE_URL` then becomes `postgresql://admitflow_api.<ref>:<password>@aws-0-ap-south-1.pooler.supabase.com:5432/postgres?sslmode=require`. Keep running migrations as `postgres`; this role cannot change the schema.
3. Under **Auth → URL configuration**, set the Site URL to `https://admitflow.in` and add `https://admitflow.in/reset-password` as a redirect URL.
4. Under **Auth → Email**, turn on email confirmation. For production volumes, configure a custom SMTP server (e.g. Resend).
5. From **Project settings → API**, collect the URL, the anon key, and the JWT secret (or rely on JWKS, which is automatic). The **service role key** goes only into `backend/.env`.
6. Make the founders super admins:
   ```sql
   update profiles set is_super_admin = true where email in ('founder1@…','founder2@…');
   ```

## 2. VPS

```bash
# Ubuntu 24.04
curl -fsSL https://get.docker.com | sh
git clone <your-repo> /opt/admitflow && cd /opt/admitflow
cp backend/.env.example backend/.env      # ENV=production, all secrets, CORS_ORIGINS=https://admitflow.in
                                          # APP_BASE_URL=https://admitflow.in  API_BASE_URL=https://api.admitflow.in
export DOMAIN=admitflow.in NEXT_PUBLIC_SUPABASE_URL=… NEXT_PUBLIC_SUPABASE_ANON_KEY=…
docker compose -f deploy/docker-compose.yml up -d --build
curl https://api.admitflow.in/health      # {"status":"ok"}
```

Firewall: `ufw allow 22,80,443/tcp && ufw enable`.

Updating: `git pull`, run migrations with `python backend/scripts/migrate.py`, then `docker compose … up -d --build`.

## 3. Backups

- Supabase Pro takes daily backups and keeps them for 7 days.
- On any tier, also run `deploy/backup.sh` nightly from cron on the VPS. It keeps 14 days of `pg_dump` output.
- Copy that backup folder off the server weekly (e.g. to a free Backblaze B2 or Cloudflare R2 bucket).
- **Test a restore once a month:** `gunzip -c file.sql.gz | psql "$STAGING_DATABASE_URL"`.

## 4. WhatsApp Cloud API (sandbox → production)

**Sandbox, which is free and works today:**

1. At developers.facebook.com, create an app of type **Business** and add the **WhatsApp** product.
2. Under **WhatsApp → API Setup**, note the test **Phone number ID** and generate a temporary access token. Add your own phone as a test recipient.
3. Under **WhatsApp → Configuration → Webhook**:
   - Callback URL: `https://api.admitflow.in/api/v1/webhooks/whatsapp`
   - Verify token: the value of `WA_VERIFY_TOKEN`
   - Subscribe to the **messages** field.
4. Put the app secret from **App settings → Basic** into `WA_APP_SECRET`.
5. In AdmitFlow, go to **Integrations → WhatsApp** and paste the phone number ID and token, then press **Send test**. This sends Meta's pre-approved `hello_world` template to your phone.
6. Reply from your phone. The message arrives through the webhook, and the AI answers within the 24-hour service window.

**Production, per institute:**

1. Each institute needs its own Meta Business account (business verification), a WhatsApp Business Account and a phone number that is not already on the WhatsApp app.
2. Create a **System User** with a permanent token that has `whatsapp_business_messaging` and `whatsapp_business_management` permissions, and paste it into Integrations. Tokens are stored encrypted with `ENCRYPTION_KEY`.
3. Submit **utility** templates for follow-ups and reminders, e.g. `course_info` with a body like `Hi {{1}}, here is the information about {{2}} you asked for…`. Enter each approved template's name on the matching follow-up rule.
4. Meta bills the institute's own payment method for template messages. Replies inside the 24-hour customer-service window are free.

**Keeping keys safe:** `ENCRYPTION_KEY` encrypts stored WhatsApp tokens. If you lose it, every institute has to reconnect. Keep it in your password manager.

## 5. Production checklist

- [ ] `ENV=production` (turns off `/docs`, turns on HSTS, refuses the mock AI provider)
- [ ] All secrets come from `.env` on the server; nothing is committed (`git ls-files | grep .env` returns nothing)
- [ ] `CORS_ORIGINS` contains only your dashboard origin
- [ ] Supabase email confirmation is on and the redirect URLs are set
- [ ] A budget alert is set on the Gemini or OpenAI account (e.g. ₹2,000/month)
- [ ] An uptime monitor watches `https://api.admitflow.in/health` (UptimeRobot free tier)
- [ ] The backup cron is running and a restore has been tested
- [ ] The founders' accounts are super admins, and the other accounts are not
