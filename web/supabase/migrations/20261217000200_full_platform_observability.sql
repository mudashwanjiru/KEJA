create table if not exists public.admin_request_metrics (
  id bigint generated always as identity primary key,
  occurred_at timestamptz not null default now(),
  route text not null check (char_length(route) between 1 and 200),
  method text not null check (method in ('GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'HEAD', 'OTHER')),
  event_type text not null check (event_type in ('api_request', 'server_error', 'page_view')),
  status_code smallint not null check (status_code between 100 and 599),
  duration_ms integer check (duration_ms is null or duration_ms >= 0),
  rss_bytes bigint check (rss_bytes is null or rss_bytes >= 0),
  heap_used_bytes bigint check (heap_used_bytes is null or heap_used_bytes >= 0),
  heap_total_bytes bigint check (heap_total_bytes is null or heap_total_bytes >= 0),
  cpu_user_microseconds bigint check (cpu_user_microseconds is null or cpu_user_microseconds >= 0),
  cpu_system_microseconds bigint check (cpu_system_microseconds is null or cpu_system_microseconds >= 0),
  sample_weight smallint not null default 1 check (sample_weight between 1 and 100),
  error_code text check (error_code is null or char_length(error_code) <= 80)
);

create index if not exists admin_request_metrics_occurred_idx
  on public.admin_request_metrics (occurred_at desc);
create index if not exists admin_request_metrics_route_occurred_idx
  on public.admin_request_metrics (route, occurred_at desc);

create table if not exists public.admin_service_health_checks (
  id bigint generated always as identity primary key,
  service_name text not null check (char_length(service_name) between 1 and 80),
  status text not null check (status in ('healthy', 'unavailable', 'unconfigured')),
  checked_at timestamptz not null default now(),
  latency_ms integer check (latency_ms is null or latency_ms >= 0),
  error_code text check (error_code is null or char_length(error_code) <= 80)
);

create index if not exists admin_service_health_checks_name_checked_idx
  on public.admin_service_health_checks (service_name, checked_at desc);

create table if not exists public.admin_health_history (
  id bigint generated always as identity primary key,
  checked_at timestamptz not null default now(),
  deployment_environment text,
  region text,
  process_uptime_seconds bigint check (process_uptime_seconds is null or process_uptime_seconds >= 0),
  rss_bytes bigint check (rss_bytes is null or rss_bytes >= 0),
  heap_used_bytes bigint check (heap_used_bytes is null or heap_used_bytes >= 0),
  heap_total_bytes bigint check (heap_total_bytes is null or heap_total_bytes >= 0),
  cpu_user_microseconds bigint check (cpu_user_microseconds is null or cpu_user_microseconds >= 0),
  cpu_system_microseconds bigint check (cpu_system_microseconds is null or cpu_system_microseconds >= 0),
  api_requests integer not null default 0 check (api_requests >= 0),
  api_errors integer not null default 0 check (api_errors >= 0),
  slow_requests integer not null default 0 check (slow_requests >= 0),
  p95_response_ms integer check (p95_response_ms is null or p95_response_ms >= 0),
  notification_pending integer not null default 0 check (notification_pending >= 0),
  notification_failed integer not null default 0 check (notification_failed >= 0),
  notification_stuck integer not null default 0 check (notification_stuck >= 0),
  status text not null check (status in ('healthy', 'degraded'))
);

create index if not exists admin_health_history_checked_idx
  on public.admin_health_history (checked_at desc);

create table if not exists public.admin_monitoring_alert_state (
  alert_key text primary key check (char_length(alert_key) between 1 and 120),
  is_active boolean not null default true,
  severity text not null check (severity in ('warning', 'critical')),
  title text not null check (char_length(title) between 1 and 120),
  message text not null check (char_length(message) between 1 and 500),
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  last_notified_at timestamptz,
  last_attempted_at timestamptz,
  last_notification_status text check (
    last_notification_status is null or last_notification_status in ('sent', 'not_configured', 'failed')
  ),
  whatsapp_error_code text,
  resolved_at timestamptz
);

create table if not exists public.admin_monitoring_alert_events (
  id bigint generated always as identity primary key,
  alert_key text not null,
  event_type text not null check (event_type in ('opened', 'reminder', 'recovered')),
  severity text not null check (severity in ('warning', 'critical')),
  message text not null check (char_length(message) between 1 and 500),
  occurred_at timestamptz not null default now(),
  whatsapp_status text not null check (whatsapp_status in ('sent', 'not_configured', 'failed')),
  whatsapp_error_code text
);

create index if not exists admin_monitoring_alert_events_occurred_idx
  on public.admin_monitoring_alert_events (occurred_at desc);

alter table public.admin_request_metrics enable row level security;
alter table public.admin_service_health_checks enable row level security;
alter table public.admin_health_history enable row level security;
alter table public.admin_monitoring_alert_state enable row level security;
alter table public.admin_monitoring_alert_events enable row level security;

revoke all on public.admin_request_metrics, public.admin_service_health_checks,
  public.admin_health_history, public.admin_monitoring_alert_state,
  public.admin_monitoring_alert_events from public, anon, authenticated;
grant select on public.admin_request_metrics, public.admin_service_health_checks,
  public.admin_health_history, public.admin_monitoring_alert_state,
  public.admin_monitoring_alert_events to authenticated;
grant insert, select, update, delete on public.admin_request_metrics,
  public.admin_service_health_checks, public.admin_health_history,
  public.admin_monitoring_alert_state, public.admin_monitoring_alert_events to service_role;

drop policy if exists admin_request_metrics_admin_read on public.admin_request_metrics;
create policy admin_request_metrics_admin_read on public.admin_request_metrics
  for select to authenticated using (private.is_platform_admin());
drop policy if exists admin_service_health_admin_read on public.admin_service_health_checks;
create policy admin_service_health_admin_read on public.admin_service_health_checks
  for select to authenticated using (private.is_platform_admin());
drop policy if exists admin_health_history_admin_read on public.admin_health_history;
create policy admin_health_history_admin_read on public.admin_health_history
  for select to authenticated using (private.is_platform_admin());
drop policy if exists admin_monitoring_alert_state_admin_read on public.admin_monitoring_alert_state;
create policy admin_monitoring_alert_state_admin_read on public.admin_monitoring_alert_state
  for select to authenticated using (private.is_platform_admin());
drop policy if exists admin_monitoring_alert_events_admin_read on public.admin_monitoring_alert_events;
create policy admin_monitoring_alert_events_admin_read on public.admin_monitoring_alert_events
  for select to authenticated using (private.is_platform_admin());

create or replace function public.record_admin_health_snapshot(
  p_deployment_environment text,
  p_region text,
  p_process_uptime_seconds bigint,
  p_rss_bytes bigint,
  p_heap_used_bytes bigint,
  p_heap_total_bytes bigint,
  p_cpu_user_microseconds bigint,
  p_cpu_system_microseconds bigint,
  p_service_checks jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  snapshot_id bigint;
  request_count integer;
  error_count integer;
  slow_count integer;
  p95_ms integer;
  pending_count integer;
  failed_count integer;
  stuck_count integer;
  health_status text;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Service role access is required';
  end if;
  if p_service_checks is null or jsonb_typeof(p_service_checks) <> 'array' then
    raise exception 'Service health checks must be a JSON array';
  end if;

  insert into public.admin_service_health_checks (service_name, status, latency_ms, error_code)
  select check_row.service_name, check_row.status, check_row.latency_ms, check_row.error_code
  from jsonb_to_recordset(p_service_checks) as check_row(
    service_name text,
    status text,
    latency_ms integer,
    error_code text
  );

  select
    coalesce(sum(sample_weight) filter (where event_type = 'api_request'), 0),
    count(*) filter (where status_code >= 500),
    count(*) filter (where event_type = 'api_request' and duration_ms >= 2000),
    percentile_cont(0.95) within group (order by duration_ms)
      filter (where event_type = 'api_request' and duration_ms is not null)::integer
  into request_count, error_count, slow_count, p95_ms
  from public.admin_request_metrics
  where occurred_at >= now() - interval '5 minutes';

  select
    count(*) filter (where status = 'pending' and next_attempt_at <= now()),
    count(*) filter (where status = 'failed'),
    count(*) filter (where status = 'processing' and claimed_at < now() - interval '5 minutes')
  into pending_count, failed_count, stuck_count
  from public.keja_notification_deliveries;

  health_status := case
    when error_count >= 3 or coalesce(p95_ms, 0) >= 2000
      or coalesce(failed_count, 0) > 0 or coalesce(stuck_count, 0) > 0 then 'degraded'
    when exists (
      select 1
      from jsonb_to_recordset(p_service_checks) as check_row(
        service_name text,
        status text,
        configured boolean,
        latency_ms integer,
        error_code text
      )
      where check_row.configured and check_row.status <> 'healthy'
    ) then 'degraded'
    else 'healthy'
  end;

  insert into public.admin_health_history (
    deployment_environment, region, process_uptime_seconds, rss_bytes,
    heap_used_bytes, heap_total_bytes, cpu_user_microseconds,
    cpu_system_microseconds, api_requests, api_errors, slow_requests,
    p95_response_ms, notification_pending, notification_failed,
    notification_stuck, status
  )
  values (
    nullif(p_deployment_environment, ''), nullif(p_region, ''),
    p_process_uptime_seconds, p_rss_bytes, p_heap_used_bytes, p_heap_total_bytes,
    p_cpu_user_microseconds, p_cpu_system_microseconds,
    coalesce(request_count, 0), coalesce(error_count, 0), coalesce(slow_count, 0),
    p95_ms, coalesce(pending_count, 0), coalesce(failed_count, 0),
    coalesce(stuck_count, 0), health_status
  )
  returning id into snapshot_id;

  delete from public.admin_request_metrics
  where occurred_at < now() - interval '30 days';
  delete from public.admin_service_health_checks
  where checked_at < now() - interval '90 days';
  delete from public.admin_health_history
  where checked_at < now() - interval '90 days';
  delete from public.admin_monitoring_alert_events
  where occurred_at < now() - interval '90 days';

  return jsonb_build_object(
    'id', snapshot_id,
    'status', health_status,
    'api_requests', coalesce(request_count, 0),
    'api_errors', coalesce(error_count, 0),
    'slow_requests', coalesce(slow_count, 0),
    'p95_response_ms', p95_ms,
    'notification_pending', coalesce(pending_count, 0),
    'notification_failed', coalesce(failed_count, 0),
    'notification_stuck', coalesce(stuck_count, 0)
  );
end;
$$;

revoke all on function public.record_admin_health_snapshot(text, text, bigint, bigint, bigint, bigint, bigint, bigint, jsonb)
  from public, anon, authenticated;
grant execute on function public.record_admin_health_snapshot(text, text, bigint, bigint, bigint, bigint, bigint, bigint, jsonb)
  to service_role;

create or replace function public.admin_observability_dashboard()
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if not private.is_platform_admin() then
    raise exception 'An MFA-verified administrator session is required';
  end if;

  return jsonb_build_object(
    'checked_at', now(),
    'request_summary', (
      select jsonb_build_object(
        'requests_24h', coalesce(sum(sample_weight) filter (where event_type = 'api_request'), 0),
        'errors_24h', count(*) filter (where status_code >= 500),
        'slow_requests_24h', count(*) filter (where event_type = 'api_request' and duration_ms >= 2000),
        'page_views_24h', count(*) filter (where event_type = 'page_view'),
        'p95_response_ms', percentile_cont(0.95) within group (order by duration_ms)
          filter (where event_type = 'api_request' and duration_ms is not null)::integer
      )
      from public.admin_request_metrics
      where occurred_at >= now() - interval '24 hours'
    ),
    'routes', coalesce((
      select jsonb_agg(route_row order by route_row.errors desc, route_row.requests desc)
      from (
        select route, sum(sample_weight) as requests,
          count(*) filter (where status_code >= 500) as errors,
          count(*) filter (where duration_ms >= 2000) as slow_requests,
          percentile_cont(0.95) within group (order by duration_ms)
            filter (where duration_ms is not null)::integer as p95_response_ms
        from public.admin_request_metrics
        where event_type = 'api_request'
          and occurred_at >= now() - interval '24 hours'
        group by route
        order by errors desc, requests desc
        limit 10
      ) as route_row
    ), '[]'::jsonb),
    'services', coalesce((
      select jsonb_agg(service_row order by service_row.service_name)
      from (
        select distinct on (service_name)
          service_name, status, checked_at, latency_ms, error_code
        from public.admin_service_health_checks
        order by service_name, checked_at desc
      ) as service_row
    ), '[]'::jsonb),
    'history', coalesce((
      select jsonb_agg(history_row order by history_row.checked_at)
      from (
        select checked_at, deployment_environment, region, process_uptime_seconds, rss_bytes, heap_used_bytes,
          heap_total_bytes, cpu_user_microseconds, cpu_system_microseconds,
          api_requests, api_errors, slow_requests, p95_response_ms,
          notification_pending, notification_failed, notification_stuck, status
        from public.admin_health_history
        where checked_at >= now() - interval '24 hours'
        order by checked_at desc
        limit 300
      ) as history_row
    ), '[]'::jsonb),
    'active_alerts', coalesce((
      select jsonb_agg(alert_row order by alert_row.severity desc, alert_row.last_seen_at desc)
      from (
        select alert_key, severity, title, message, first_seen_at, last_seen_at,
          last_notified_at, last_notification_status, whatsapp_error_code
        from public.admin_monitoring_alert_state
        where is_active
      ) as alert_row
    ), '[]'::jsonb),
    'recent_alerts', coalesce((
      select jsonb_agg(alert_row order by alert_row.occurred_at desc)
      from (
        select alert_key, event_type, severity, message, occurred_at,
          whatsapp_status, whatsapp_error_code
        from public.admin_monitoring_alert_events
        order by occurred_at desc
        limit 20
      ) as alert_row
    ), '[]'::jsonb),
    'activity_by_route', coalesce((
      select jsonb_agg(activity_row order by activity_row.requests desc)
      from (
        select route, sum(sample_weight) as requests, 'api_request' as activity_type
        from public.admin_request_metrics
        where event_type = 'api_request'
          and occurred_at >= now() - interval '24 hours'
        group by route
        union all
        select route, count(*) as requests, 'page_view' as activity_type
        from public.admin_request_metrics
        where event_type = 'page_view'
          and occurred_at >= now() - interval '24 hours'
        group by route
        order by requests desc
        limit 20
      ) as activity_row
    ), '[]'::jsonb),
    'page_views_24h', (
      select count(*) from public.admin_request_metrics
      where event_type = 'page_view' and occurred_at >= now() - interval '24 hours'
    )
  );
end;
$$;

revoke all on function public.admin_observability_dashboard() from public, anon, authenticated;
grant execute on function public.admin_observability_dashboard() to authenticated;

notify pgrst, 'reload schema';
