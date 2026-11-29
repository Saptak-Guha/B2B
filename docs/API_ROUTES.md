# API route reference

Generated from the FastAPI app. Interactive docs: `GET /docs` (disabled when `ENV=production`).

All authenticated routes take `Authorization: Bearer <Supabase access token>`. Tenant routes re-check the caller's membership of `{institute_id}` in the database on every request (404 if not a member). Counsellors only see leads/conversations assigned to them or unassigned. Public widget routes check the institute's domain allow-list via `Origin`; the webhook checks Meta's `X-Hub-Signature-256`.

| Method | Path | Who | Purpose |
|---|---|---|---|
| GET | `/api/v1/me` | any logged-in user | me |
| PATCH | `/api/v1/me` | any logged-in user | update me |
| POST | `/api/v1/institutes` | any logged-in user | create institute |
| GET | `/api/v1/institutes/{institute_id}` | owner, counsellor | get institute |
| PATCH | `/api/v1/institutes/{institute_id}` | owner | update institute |
| POST | `/api/v1/institutes/{institute_id}/widget-key/rotate` | owner | rotate widget key |
| GET | `/api/v1/institutes/{institute_id}/branches` | owner, counsellor | list branches |
| POST | `/api/v1/institutes/{institute_id}/branches` | owner | create branch |
| DELETE | `/api/v1/institutes/{institute_id}/branches/{branch_id}` | owner | delete branch |
| GET | `/api/v1/institutes/{institute_id}/notifications` | owner, counsellor | notifications |
| POST | `/api/v1/institutes/{institute_id}/notifications/read` | owner, counsellor | mark read |
| GET | `/api/v1/institutes/{institute_id}/audit-logs` | owner | audit logs |
| GET | `/api/v1/institutes/{institute_id}/export` | owner | export all |
| DELETE | `/api/v1/institutes/{institute_id}` | owner | delete institute |
| GET | `/api/v1/institutes/{institute_id}/courses` | owner, counsellor | list courses |
| POST | `/api/v1/institutes/{institute_id}/courses` | owner | create course |
| PATCH | `/api/v1/institutes/{institute_id}/courses/{course_id}` | owner | update course |
| DELETE | `/api/v1/institutes/{institute_id}/courses/{course_id}` | owner | delete course |
| POST | `/api/v1/institutes/{institute_id}/courses/import-csv` | owner | Columns: name, description, duration, fee_amount, fee_notes, eligibility, mode |
| POST | `/api/v1/institutes/{institute_id}/courses/{course_id}/batches` | owner | create batch |
| PATCH | `/api/v1/institutes/{institute_id}/batches/{batch_id}` | owner | update batch |
| DELETE | `/api/v1/institutes/{institute_id}/batches/{batch_id}` | owner | delete batch |
| GET | `/api/v1/institutes/{institute_id}/knowledge` | owner, counsellor | list docs |
| POST | `/api/v1/institutes/{institute_id}/knowledge` | owner | create doc |
| PATCH | `/api/v1/institutes/{institute_id}/knowledge/{doc_id}` | owner | update doc |
| DELETE | `/api/v1/institutes/{institute_id}/knowledge/{doc_id}` | owner | delete doc |
| POST | `/api/v1/institutes/{institute_id}/knowledge/import-csv` | owner | Columns: title, category, content (FAQ style: title=question, content=answer) |
| POST | `/api/v1/institutes/{institute_id}/knowledge/search` | owner, counsellor | Shows exactly what the AI would retrieve for a question — for debugging answers. |
| GET | `/api/v1/institutes/{institute_id}/leads` | owner, counsellor | list leads |
| POST | `/api/v1/institutes/{institute_id}/leads` | owner, counsellor | create lead |
| GET | `/api/v1/institutes/{institute_id}/leads/export.csv` | owner | export leads |
| POST | `/api/v1/institutes/{institute_id}/leads/import-csv` | owner | Columns: name, phone, email, course. Imported leads have consent 'unknown' (no automation). |
| GET | `/api/v1/institutes/{institute_id}/leads/duplicates` | owner | Possible duplicates the phone constraint can't catch: same email, or very similar names + same course. |
| GET | `/api/v1/institutes/{institute_id}/leads/{lead_id}` | owner, counsellor | get lead |
| PATCH | `/api/v1/institutes/{institute_id}/leads/{lead_id}` | owner, counsellor | update lead |
| POST | `/api/v1/institutes/{institute_id}/leads/{lead_id}/assign` | owner, counsellor | assign lead |
| POST | `/api/v1/institutes/{institute_id}/leads/{lead_id}/notes` | owner, counsellor | add note |
| POST | `/api/v1/institutes/{institute_id}/leads/{lead_id}/consent` | owner, counsellor | set consent |
| DELETE | `/api/v1/institutes/{institute_id}/leads/{lead_id}` | owner | Right-to-erasure: deletes the lead and (via cascade) notes, appointments, consent records; conversations |
| GET | `/api/v1/institutes/{institute_id}/conversations` | owner, counsellor | list conversations |
| GET | `/api/v1/institutes/{institute_id}/conversations/{conv_id}/messages` | owner, counsellor | conversation messages |
| POST | `/api/v1/institutes/{institute_id}/conversations/{conv_id}/takeover` | owner, counsellor | takeover |
| POST | `/api/v1/institutes/{institute_id}/conversations/{conv_id}/release` | owner, counsellor | release |
| POST | `/api/v1/institutes/{institute_id}/conversations/{conv_id}/close` | owner, counsellor | close |
| POST | `/api/v1/institutes/{institute_id}/conversations/{conv_id}/messages` | owner, counsellor | reply |
| GET | `/api/v1/institutes/{institute_id}/slots` | owner, counsellor | list slots |
| POST | `/api/v1/institutes/{institute_id}/slots` | owner, counsellor | create slot |
| POST | `/api/v1/institutes/{institute_id}/slots/bulk` | owner, counsellor | bulk slots |
| DELETE | `/api/v1/institutes/{institute_id}/slots/{slot_id}` | owner, counsellor | deactivate slot |
| GET | `/api/v1/institutes/{institute_id}/appointments` | owner, counsellor | list appointments |
| POST | `/api/v1/institutes/{institute_id}/appointments` | owner, counsellor | create appointment |
| POST | `/api/v1/institutes/{institute_id}/appointments/{appointment_id}/reschedule` | owner, counsellor | reschedule |
| POST | `/api/v1/institutes/{institute_id}/appointments/{appointment_id}/status` | owner, counsellor | appointment status |
| GET | `/api/v1/institutes/{institute_id}/followup-rules` | owner, counsellor | list rules |
| POST | `/api/v1/institutes/{institute_id}/followup-rules` | owner | create rule |
| PATCH | `/api/v1/institutes/{institute_id}/followup-rules/{rule_id}` | owner | update rule |
| DELETE | `/api/v1/institutes/{institute_id}/followup-rules/{rule_id}` | owner | delete rule |
| GET | `/api/v1/institutes/{institute_id}/followup-jobs` | owner, counsellor | list jobs |
| GET | `/api/v1/institutes/{institute_id}/analytics/overview` | owner, counsellor | overview |
| GET | `/api/v1/plans` | public | plans |
| GET | `/api/v1/institutes/{institute_id}/team` | owner, counsellor | team |
| POST | `/api/v1/institutes/{institute_id}/team` | owner | invite |
| PATCH | `/api/v1/institutes/{institute_id}/team/{member_id}` | owner | update member |
| GET | `/api/v1/institutes/{institute_id}/subscription` | owner | subscription |
| POST | `/api/v1/institutes/{institute_id}/subscription/plan` | owner | Owner selects a plan. Billing activation happens when the super admin verifies a payment. |
| POST | `/api/v1/institutes/{institute_id}/payments` | owner | submit payment |
| GET | `/api/v1/institutes/{institute_id}/integrations` | owner | integrations |
| PUT | `/api/v1/institutes/{institute_id}/integrations/whatsapp` | owner | connect whatsapp |
| DELETE | `/api/v1/institutes/{institute_id}/integrations/whatsapp` | owner | disconnect whatsapp |
| POST | `/api/v1/institutes/{institute_id}/integrations/whatsapp/test` | owner | Sends Meta's pre-approved 'hello_world' template — works in the Cloud API sandbox. |
| GET | `/api/v1/public/widget/{key}/config` | public | widget config |
| POST | `/api/v1/public/widget/{key}/session` | public | widget session |
| POST | `/api/v1/public/widget/{key}/messages` | public | widget message |
| GET | `/api/v1/public/widget/{key}/messages` | public | widget poll |
| GET | `/api/v1/public/widget/{key}/slots` | public | widget slots |
| POST | `/api/v1/public/widget/{key}/book` | public | widget book |
| POST | `/api/v1/public/widget/{key}/opt-out` | public | widget opt out |
| POST | `/api/v1/public/widget/{key}/human` | public | widget human |
| GET | `/api/v1/webhooks/whatsapp` | public | whatsapp verify |
| POST | `/api/v1/webhooks/whatsapp` | public | whatsapp webhook |
| POST | `/api/v1/public/demo-requests` | public | demo request |
| GET | `/api/v1/admin/overview` | super admin | overview |
| GET | `/api/v1/admin/institutes` | super admin | institutes |
| POST | `/api/v1/admin/institutes/{institute_id}/status` | super admin | set status |
| PATCH | `/api/v1/admin/subscriptions/{institute_id}` | super admin | update subscription |
| GET | `/api/v1/admin/payments` | super admin | payments |
| POST | `/api/v1/admin/payments/{payment_id}/verify` | super admin | Manual verification (UPI/bank). Approving a subscription payment activates/extends the plan. |
| GET | `/api/v1/admin/usage` | super admin | usage |
| GET | `/api/v1/admin/audit-logs` | super admin | audit logs |
| GET | `/api/v1/admin/demo-requests` | super admin | demo requests |
| PATCH | `/api/v1/admin/demo-requests/{req_id}` | super admin | demo status |
| GET | `/api/v1/admin/settings` | super admin | get settings |
| PUT | `/api/v1/admin/settings` | super admin | put setting |
| GET | `/health` | public | health |
| GET | `/widget.js` | public | widget js |
