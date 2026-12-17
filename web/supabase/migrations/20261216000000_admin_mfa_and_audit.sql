create table if not exists public.admin_audit_log (
  id uuid primary key default gen_random_uuid(),
  admin_user_id uuid not null references auth.users(id) on delete cascade,
  action text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint admin_audit_action_not_blank check (length(btrim(action)) > 0)
);

create index if not exists admin_audit_log_created_at_idx
  on public.admin_audit_log (created_at desc);
create index if not exists admin_audit_log_admin_user_idx
  on public.admin_audit_log (admin_user_id, created_at desc);

alter table public.admin_audit_log enable row level security;
revoke all on public.admin_audit_log from public, anon, authenticated;
grant select on public.admin_audit_log to authenticated;

drop policy if exists admin_audit_log_admin_read on public.admin_audit_log;
create policy admin_audit_log_admin_read
  on public.admin_audit_log for select to authenticated
  using (private.is_platform_admin());

create or replace function private.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select coalesce(auth.jwt()->>'aal', '') = 'aal2'
    and exists (
      select 1
      from public.platform_user_roles
      where user_id = (select auth.uid())
        and role = 'admin'
    );
$$;

revoke all on function private.is_platform_admin() from public, anon, authenticated;
grant execute on function private.is_platform_admin() to anon, authenticated;

create or replace function public.record_admin_audit_event(
  p_action text,
  p_details jsonb default '{}'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  event_id uuid;
begin
  if not private.is_platform_admin() then
    raise exception 'An MFA-verified administrator session is required';
  end if;
  if length(btrim(coalesce(p_action, ''))) = 0 then
    raise exception 'Audit action is required';
  end if;
  if p_details is null or jsonb_typeof(p_details) <> 'object' then
    raise exception 'Audit details must be a JSON object';
  end if;

  insert into public.admin_audit_log (admin_user_id, action, details)
  values ((select auth.uid()), btrim(p_action), p_details)
  returning id into event_id;

  return event_id;
end;
$$;

revoke all on function public.record_admin_audit_event(text, jsonb) from public, anon, authenticated;
grant execute on function public.record_admin_audit_event(text, jsonb) to authenticated;

notify pgrst, 'reload schema';
