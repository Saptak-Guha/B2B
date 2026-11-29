-- Hardening from the Supabase security advisor.
-- Postgres grants EXECUTE on new functions to PUBLIC, so revoking from anon alone isn't enough.

alter function public.set_updated_at() set search_path = public;

-- Trigger function: never callable over RPC.
revoke execute on function public.handle_new_user() from public, anon, authenticated;

-- RLS helper functions: only signed-in users need them (policies evaluate them as the caller).
-- They only reveal the caller's own role/membership, never other users' data.
revoke execute on function public.is_super_admin(), public.member_role(uuid), public.is_member(uuid),
  public.can_see_lead(uuid, uuid) from public, anon;
grant execute on function public.is_super_admin(), public.member_role(uuid), public.is_member(uuid),
  public.can_see_lead(uuid, uuid) to authenticated;
