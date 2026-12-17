create table if not exists public.keja_notification_dispatch_runs (
  id uuid primary key default gen_random_uuid(),
  status text not null check (status in ('running', 'succeeded', 'failed')),
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  claimed_count integer not null default 0 check (claimed_count >= 0),
  sent_count integer not null default 0 check (sent_count >= 0),
  retried_count integer not null default 0 check (retried_count >= 0),
  failed_count integer not null default 0 check (failed_count >= 0),
  error_code text
);

create index if not exists keja_notification_dispatch_runs_started_idx
  on public.keja_notification_dispatch_runs (started_at desc);

alter table public.keja_notification_dispatch_runs enable row level security;
revoke all on public.keja_notification_dispatch_runs from public, anon, authenticated;
grant select, insert, update on public.keja_notification_dispatch_runs to service_role;

create or replace function public.admin_notification_job_health()
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  latest_run public.keja_notification_dispatch_runs%rowtype;
begin
  if not private.is_platform_admin() then
    raise exception 'An MFA-verified administrator session is required';
  end if;

  select *
  into latest_run
  from public.keja_notification_dispatch_runs
  order by started_at desc
  limit 1;

  return jsonb_build_object(
    'checked_at', now(),
    'pending_due', (
      select count(*) from public.keja_notification_deliveries
      where status = 'pending' and next_attempt_at <= now()
    ),
    'pending_over_15m', (
      select count(*) from public.keja_notification_deliveries
      where status = 'pending'
        and next_attempt_at <= now()
        and created_at < now() - interval '15 minutes'
    ),
    'failed', (
      select count(*) from public.keja_notification_deliveries where status = 'failed'
    ),
    'stuck_processing', (
      select count(*) from public.keja_notification_deliveries
      where status = 'processing' and claimed_at < now() - interval '5 minutes'
    ),
    'latest_run', case when latest_run.id is null then null else jsonb_build_object(
      'status', latest_run.status,
      'started_at', latest_run.started_at,
      'completed_at', latest_run.completed_at,
      'claimed_count', latest_run.claimed_count,
      'sent_count', latest_run.sent_count,
      'retried_count', latest_run.retried_count,
      'failed_count', latest_run.failed_count,
      'error_code', latest_run.error_code
    ) end
  );
end;
$$;

revoke all on function public.admin_notification_job_health() from public, anon, authenticated;
grant execute on function public.admin_notification_job_health() to authenticated;

notify pgrst, 'reload schema';
