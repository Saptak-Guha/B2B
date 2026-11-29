-- Row-level security. Defence in depth: the FastAPI backend is the only writer and
-- enforces tenancy itself; these policies make the Supabase anon/authenticated keys
-- harmless even if someone calls PostgREST directly with them.
--
-- Rules:
--  * anon: no access to any table.
--  * authenticated: read-only, scoped to institutes they are an active member of.
--  * counsellors only see leads (and their conversations) that are assigned to them or unassigned.
--  * secrets, webhooks, payments-internal, audit and usage tables: no client access at all.
--  * all writes go through the backend (table owner bypasses RLS).

create or replace function public.is_super_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select is_super_admin from public.profiles where id = auth.uid()), false)
$$;

create or replace function public.member_role(inst uuid) returns text
language sql stable security definer set search_path = public as $$
  select role from public.institute_members
  where institute_id = inst and user_id = auth.uid() and is_active
$$;

create or replace function public.is_member(inst uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.member_role(inst) is not null
$$;

create or replace function public.can_see_lead(inst uuid, assignee uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select case public.member_role(inst)
    when 'owner' then true
    when 'counsellor' then assignee is null or assignee = auth.uid()
    else false end
$$;

revoke execute on function public.is_super_admin(), public.member_role(uuid), public.is_member(uuid),
  public.can_see_lead(uuid, uuid) from anon;

do $$
declare t text;
begin
  foreach t in array array['profiles','institutes','branches','institute_members','courses','batches',
    'knowledge_documents','knowledge_chunks','leads','lead_notes','lead_assignments','conversations',
    'messages','availability_slots','appointments','followup_rules','followup_jobs','consent_records',
    'subscriptions','payments','usage_logs','institute_integrations','webhook_events','notifications',
    'audit_logs','demo_requests','platform_settings']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('revoke insert, update, delete, truncate on public.%I from authenticated', t);
  end loop;
end $$;

-- RLS is ENABLE (not FORCE): the backend connects as table owner and bypasses it;
-- anon/authenticated roles are bound by the policies below.

create policy profiles_self on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_super_admin()
         or exists (select 1 from public.institute_members m
                    where m.user_id = profiles.id and public.is_member(m.institute_id)));

create policy institutes_member on public.institutes for select to authenticated
  using (public.is_member(id) or public.is_super_admin());

create policy members_member on public.institute_members for select to authenticated
  using (public.is_member(institute_id) or public.is_super_admin());

-- simple tenant-scoped read tables
do $$
declare t text;
begin
  foreach t in array array['branches','courses','batches','knowledge_documents','knowledge_chunks',
    'availability_slots','followup_rules','subscriptions','notifications']
  loop
    execute format(
      'create policy %I on public.%I for select to authenticated using (public.is_member(institute_id) or public.is_super_admin())',
      t || '_member', t);
  end loop;
end $$;

create policy leads_visible on public.leads for select to authenticated
  using (public.can_see_lead(institute_id, assigned_to) or public.is_super_admin());

create policy lead_notes_visible on public.lead_notes for select to authenticated
  using (exists (select 1 from public.leads l where l.id = lead_notes.lead_id
                 and public.can_see_lead(l.institute_id, l.assigned_to)));

create policy conversations_visible on public.conversations for select to authenticated
  using (public.member_role(institute_id) = 'owner'
         or (public.member_role(institute_id) = 'counsellor'
             and (assigned_to is null or assigned_to = auth.uid())));

create policy messages_visible on public.messages for select to authenticated
  using (exists (select 1 from public.conversations c where c.id = messages.conversation_id
                 and (public.member_role(c.institute_id) = 'owner'
                      or (public.member_role(c.institute_id) = 'counsellor'
                          and (c.assigned_to is null or c.assigned_to = auth.uid())))));

create policy appointments_member on public.appointments for select to authenticated
  using (public.is_member(institute_id));

create policy payments_owner on public.payments for select to authenticated
  using (public.member_role(institute_id) = 'owner' or public.is_super_admin());

create policy audit_owner on public.audit_logs for select to authenticated
  using (public.is_super_admin() or (institute_id is not null and public.member_role(institute_id) = 'owner'));

-- No policies (=> no client access): lead_assignments, followup_jobs, consent_records, usage_logs,
-- institute_integrations, webhook_events, demo_requests, platform_settings.
