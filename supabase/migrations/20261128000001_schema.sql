-- AdmitFlow AI — core multi-tenant schema
-- Target: Supabase Postgres 15+. Every tenant table carries institute_id.

create extension if not exists pgcrypto;
create extension if not exists pg_trgm;
create extension if not exists btree_gist;
-- pgvector is optional: enabled on Supabase, skipped where unavailable (e.g. bare local Postgres).
do $$ begin
  create extension if not exists vector;
exception when others then
  raise notice 'pgvector not available; semantic retrieval disabled';
end $$;

create or replace function public.set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- ---------------------------------------------------------------- identity
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  full_name text,
  phone text,
  is_super_admin boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, full_name)
  values (new.id, new.email, coalesce(new.raw_user_meta_data->>'full_name', ''))
  on conflict (id) do nothing;
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------- tenants
create table public.institutes (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 2 and 160),
  slug text not null unique check (slug ~ '^[a-z0-9-]{3,80}$'),
  contact_email text,
  contact_phone text,
  address text,
  city text not null default 'Kolkata',
  website text,
  languages text[] not null default array['en'],
  business_hours jsonb not null default '{}'::jsonb,
  timezone text not null default 'Asia/Kolkata',
  status text not null default 'trial' check (status in ('trial','active','suspended','cancelled')),
  widget_key text not null unique default ('pk_' || encode(gen_random_bytes(18), 'hex')),
  allowed_domains text[] not null default '{}',
  widget_branding jsonb not null default '{"primary_color":"#4F46E5","greeting":"Hi! How can I help you with admissions today?"}'::jsonb,
  ai_settings jsonb not null default '{"custom_instructions":"","max_followups":4,"model":null}'::jsonb,
  data_retention_days integer not null default 365 check (data_retention_days between 30 and 3650),
  onboarding_completed boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.branches (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null references public.institutes(id) on delete cascade,
  name text not null,
  address text,
  phone text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.branches (institute_id);

create table public.institute_members (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null references public.institutes(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null check (role in ('owner','counsellor')),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (institute_id, user_id)
);
create index on public.institute_members (user_id);

-- ---------------------------------------------------------------- catalogue
create table public.courses (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null references public.institutes(id) on delete cascade,
  branch_id uuid references public.branches(id) on delete set null,
  name text not null check (length(name) between 2 and 160),
  description text not null default '',
  duration text not null default '',
  fee_amount numeric(12,2) check (fee_amount is null or fee_amount >= 0),
  fee_currency text not null default 'INR',
  fee_notes text not null default '',
  eligibility text not null default '',
  mode text not null default 'offline' check (mode in ('online','offline','hybrid')),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index courses_institute_name_uq on public.courses (institute_id, lower(name));

create table public.batches (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null references public.institutes(id) on delete cascade,
  course_id uuid not null references public.courses(id) on delete cascade,
  name text not null,
  schedule text not null default '',          -- e.g. "Mon/Wed/Fri 6–8 PM"
  start_date date,
  seats_total integer check (seats_total is null or seats_total >= 0),
  seats_available integer check (seats_available is null or seats_available >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.batches (institute_id, course_id);

-- ---------------------------------------------------------------- knowledge base
create table public.knowledge_documents (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null references public.institutes(id) on delete cascade,
  title text not null check (length(title) between 2 and 200),
  category text not null default 'faq'
    check (category in ('course','fees','batch','faq','admission','refund','contact','offer','other')),
  content text not null check (length(content) between 1 and 50000),
  source text not null default 'manual' check (source in ('manual','csv','pdf','website')),
  is_published boolean not null default true,
  valid_until date,                              -- offers expire automatically
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.knowledge_documents (institute_id, category);

create table public.knowledge_chunks (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null references public.institutes(id) on delete cascade,
  document_id uuid not null references public.knowledge_documents(id) on delete cascade,
  chunk_index integer not null,
  content text not null,
  tsv tsvector generated always as (to_tsvector('simple', content)) stored,
  created_at timestamptz not null default now(),
  unique (document_id, chunk_index)
);
create index knowledge_chunks_tsv_idx on public.knowledge_chunks using gin (tsv);
create index knowledge_chunks_trgm_idx on public.knowledge_chunks using gin (content gin_trgm_ops);
create index on public.knowledge_chunks (institute_id);

do $$ begin
  if exists (select 1 from pg_extension where extname = 'vector') then
    alter table public.knowledge_chunks add column embedding vector(768);
  end if;
end $$;

-- ---------------------------------------------------------------- CRM
create table public.leads (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null references public.institutes(id) on delete cascade,
  branch_id uuid references public.branches(id) on delete set null,
  name text,
  phone text check (phone is null or phone ~ '^\+[1-9][0-9]{7,14}$'),   -- E.164
  email text,
  preferred_language text not null default 'en'
    check (preferred_language in ('en','bn','hi','hinglish','banglish')),
  interested_course_id uuid references public.courses(id) on delete set null,
  interested_course_text text,
  source text not null default 'website' check (source in ('website','whatsapp','manual','csv','other')),
  stage text not null default 'new_enquiry' check (stage in (
    'new_enquiry','contacted','qualified','counselling_scheduled',
    'demo_attended','admission_pending','admission_confirmed','lost')),
  assigned_to uuid references public.profiles(id) on delete set null,
  last_interaction_at timestamptz,
  next_followup_at timestamptz,
  consent_status text not null default 'unknown' check (consent_status in ('unknown','granted','withdrawn')),
  automation_paused boolean not null default false,
  is_minor boolean,                          -- DPDP: minors need guardian consent before marketing
  guardian_consent boolean not null default false,
  lost_reason text,
  first_response_seconds integer,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index leads_institute_phone_uq on public.leads (institute_id, phone) where phone is not null;
create index leads_institute_email_idx on public.leads (institute_id, lower(email)) where email is not null;
create index on public.leads (institute_id, stage);
create index on public.leads (institute_id, created_at desc);
create index on public.leads (assigned_to);
create index leads_name_trgm on public.leads using gin (name gin_trgm_ops);

create table public.lead_notes (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null references public.institutes(id) on delete cascade,
  lead_id uuid not null references public.leads(id) on delete cascade,
  author_id uuid references public.profiles(id) on delete set null,
  body text not null check (length(body) between 1 and 5000),
  created_at timestamptz not null default now()
);
create index on public.lead_notes (lead_id, created_at desc);

create table public.lead_assignments (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null references public.institutes(id) on delete cascade,
  lead_id uuid not null references public.leads(id) on delete cascade,
  assigned_to uuid references public.profiles(id) on delete set null,
  assigned_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index on public.lead_assignments (lead_id);

-- ---------------------------------------------------------------- conversations
create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null references public.institutes(id) on delete cascade,
  lead_id uuid references public.leads(id) on delete set null,
  channel text not null check (channel in ('website','whatsapp')),
  external_id text not null,                  -- widget visitor id or WhatsApp wa_id
  status text not null default 'open' check (status in ('open','closed')),
  handler text not null default 'ai' check (handler in ('ai','human')),
  needs_human boolean not null default false,
  assigned_to uuid references public.profiles(id) on delete set null,
  language text not null default 'en',
  last_message_at timestamptz not null default now(),
  last_inbound_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (institute_id, channel, external_id)
);
create index on public.conversations (institute_id, last_message_at desc);
create index on public.conversations (lead_id);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null references public.institutes(id) on delete cascade,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  direction text not null check (direction in ('inbound','outbound')),
  sender text not null check (sender in ('student','ai','counsellor','system')),
  sender_user_id uuid references public.profiles(id) on delete set null,
  body text not null,
  provider_message_id text unique,
  status text not null default 'sent' check (status in ('received','queued','sent','delivered','read','failed')),
  error text,
  template_name text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index on public.messages (conversation_id, created_at);
create index on public.messages (institute_id, created_at desc);

-- ---------------------------------------------------------------- scheduling
create table public.availability_slots (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null references public.institutes(id) on delete cascade,
  counsellor_id uuid references public.profiles(id) on delete cascade,
  course_id uuid references public.courses(id) on delete set null,
  kind text not null check (kind in ('demo','counselling')),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  capacity integer not null default 1 check (capacity between 1 and 500),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at),
  -- a counsellor cannot hold two overlapping active slots
  exclude using gist (counsellor_id with =, tstzrange(starts_at, ends_at) with &&)
    where (is_active and counsellor_id is not null)
);
create index on public.availability_slots (institute_id, starts_at);

create table public.appointments (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null references public.institutes(id) on delete cascade,
  slot_id uuid not null references public.availability_slots(id) on delete restrict,
  lead_id uuid not null references public.leads(id) on delete cascade,
  kind text not null check (kind in ('demo','counselling')),
  status text not null default 'booked' check (status in ('booked','cancelled','completed','no_show')),
  booked_via text not null default 'dashboard' check (booked_via in ('widget','whatsapp','dashboard')),
  notes text not null default '',
  google_event_id text,
  reminder_sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- the same lead cannot hold two active bookings in one slot
create unique index appointments_slot_lead_active_uq on public.appointments (slot_id, lead_id) where status = 'booked';
create index on public.appointments (institute_id, created_at desc);
create index on public.appointments (slot_id) where status = 'booked';

-- ---------------------------------------------------------------- automation
create table public.followup_rules (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null references public.institutes(id) on delete cascade,
  name text not null,
  day_offset integer not null check (day_offset between 0 and 60),
  channel text not null default 'whatsapp' check (channel in ('whatsapp','email')),
  message_template text not null check (length(message_template) between 1 and 1000),
  wa_template_name text,                       -- approved Meta template for outside the 24h window
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (institute_id, day_offset, channel)
);

create table public.followup_jobs (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null references public.institutes(id) on delete cascade,
  lead_id uuid not null references public.leads(id) on delete cascade,
  rule_id uuid not null references public.followup_rules(id) on delete cascade,
  scheduled_at timestamptz not null,
  status text not null default 'pending' check (status in ('pending','sent','skipped','failed','cancelled')),
  attempts integer not null default 0,
  last_error text,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (lead_id, rule_id)
);
create index followup_jobs_due_idx on public.followup_jobs (scheduled_at) where status = 'pending';

create table public.consent_records (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null references public.institutes(id) on delete cascade,
  lead_id uuid not null references public.leads(id) on delete cascade,
  channel text not null check (channel in ('website','whatsapp','email','manual')),
  action text not null check (action in ('opt_in','opt_out')),
  source text not null,                         -- 'student_message', 'widget_checkbox', 'counsellor'
  evidence text,
  created_at timestamptz not null default now()
);
create index on public.consent_records (lead_id, created_at desc);

-- ---------------------------------------------------------------- billing
create table public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null unique references public.institutes(id) on delete cascade,
  plan text not null check (plan in ('starter','growth','premium')),
  status text not null default 'trial' check (status in ('trial','pending_payment','active','past_due','suspended','cancelled')),
  monthly_price numeric(12,2) not null,
  setup_fee numeric(12,2) not null,
  monthly_ai_reply_limit integer not null,
  monthly_wa_message_limit integer not null,
  extra_message_price numeric(8,2) not null default 0.50,
  current_period_start date,
  current_period_end date,
  trial_ends_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null references public.institutes(id) on delete cascade,
  subscription_id uuid references public.subscriptions(id) on delete set null,
  amount numeric(12,2) not null check (amount > 0),
  currency text not null default 'INR',
  kind text not null check (kind in ('setup','subscription','addon')),
  method text not null check (method in ('upi','bank_transfer','cash','cheque','razorpay')),
  reference text not null check (length(reference) between 3 and 120),
  status text not null default 'submitted' check (status in ('submitted','verified','rejected')),
  months integer not null default 1 check (months between 1 and 24),
  verified_by uuid references public.profiles(id) on delete set null,
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (method, reference)
);
create index on public.payments (institute_id, created_at desc);

create table public.usage_logs (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid references public.institutes(id) on delete cascade,
  kind text not null check (kind in ('ai_reply','embedding','wa_outbound','widget_message')),
  provider text,
  model text,
  input_tokens integer not null default 0,
  output_tokens integer not null default 0,
  cost_inr numeric(12,6) not null default 0,
  conversation_id uuid references public.conversations(id) on delete set null,
  created_at timestamptz not null default now()
);
create index on public.usage_logs (institute_id, created_at desc);
create index on public.usage_logs (created_at desc);

-- ---------------------------------------------------------------- integrations & platform
create table public.institute_integrations (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null references public.institutes(id) on delete cascade,
  provider text not null check (provider in ('whatsapp','google_calendar')),
  config jsonb not null default '{}'::jsonb,      -- non-secret ids (phone_number_id, waba_id …)
  secret_encrypted text,                            -- Fernet-encrypted access token
  status text not null default 'connected' check (status in ('connected','error','disconnected')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (institute_id, provider)
);
create unique index integrations_wa_phone_uq on public.institute_integrations ((config->>'phone_number_id'))
  where provider = 'whatsapp';

create table public.webhook_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  event_id text not null,
  institute_id uuid references public.institutes(id) on delete set null,
  payload jsonb not null,
  status text not null default 'received' check (status in ('received','processed','failed','ignored')),
  attempts integer not null default 0,
  error text,
  created_at timestamptz not null default now(),
  processed_at timestamptz,
  unique (provider, event_id)
);
create index webhook_events_retry_idx on public.webhook_events (created_at) where status in ('received','failed');

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null references public.institutes(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete cascade,  -- null = all owners
  kind text not null,
  title text not null,
  body text not null default '',
  link text,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index on public.notifications (institute_id, created_at desc);

create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid references public.institutes(id) on delete set null,
  actor_id uuid references public.profiles(id) on delete set null,
  action text not null,
  entity_type text not null,
  entity_id uuid,
  metadata jsonb not null default '{}'::jsonb,
  ip inet,
  created_at timestamptz not null default now()
);
create index on public.audit_logs (institute_id, created_at desc);
create index on public.audit_logs (created_at desc);

create table public.demo_requests (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  institute_name text not null,
  phone text not null,
  email text,
  city text,
  message text,
  status text not null default 'new' check (status in ('new','contacted','closed')),
  created_at timestamptz not null default now()
);

create table public.platform_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

-- updated_at triggers
do $$
declare t text;
begin
  foreach t in array array['profiles','institutes','branches','institute_members','courses','batches',
    'knowledge_documents','leads','conversations','availability_slots','appointments','followup_rules',
    'followup_jobs','subscriptions','payments','institute_integrations']
  loop
    execute format('create trigger set_updated_at before update on public.%I for each row execute function public.set_updated_at()', t);
  end loop;
end $$;
