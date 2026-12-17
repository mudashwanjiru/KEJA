alter table public.admin_monitoring_alert_state
  add column if not exists last_attempted_at timestamptz,
  add column if not exists last_notification_status text
    check (last_notification_status is null or last_notification_status in ('sent', 'not_configured', 'failed'));
