create or replace function public.admin_platform_monitoring()
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
begin
  if not private.is_platform_admin() then
    raise exception 'An MFA-verified administrator session is required';
  end if;

  return jsonb_build_object(
    'checked_at', now(),
    'modules', jsonb_build_array(
      jsonb_build_object(
        'name', 'Residential properties',
        'total', (select count(*) from public.rental_properties),
        'pending', (select count(*) from public.rental_properties where verification_status = 'pending')
      ),
      jsonb_build_object(
        'name', 'Commercial stalls',
        'total', (select count(*) from public.stalls),
        'pending', (select count(*) from public.stalls where review_status = 'pending')
      ),
      jsonb_build_object(
        'name', 'Home services',
        'total', (select count(*) from public.service_providers),
        'pending', (select count(*) from public.service_providers where verification_status = 'pending')
      ),
      jsonb_build_object(
        'name', 'Everyday directory',
        'total', (select count(*) from public.keja_directory_listings),
        'pending', (select count(*) from public.keja_directory_listings where status = 'pending')
      ),
      jsonb_build_object(
        'name', 'Community',
        'total', (
          (select count(*) from public.property_jobs)
          + (select count(*) from public.neighborhood_places)
          + (select count(*) from public.neighborhood_notices)
          + (select count(*) from public.vendor_posts)
        ),
        'pending', (
          (select count(*) from public.property_jobs where status = 'pending')
          + (select count(*) from public.neighborhood_places where status = 'pending')
          + (select count(*) from public.neighborhood_notices where status = 'pending')
          + (select count(*) from public.vendor_posts where status = 'pending')
        )
      ),
      jsonb_build_object(
        'name', 'Open reports',
        'total', (
          (select count(*) from public.rental_property_reports)
          + (select count(*) from public.commercial_stall_reports)
        ),
        'pending', (
          (select count(*) from public.rental_property_reports where status in ('pending', 'reviewing'))
          + (select count(*) from public.commercial_stall_reports where status in ('pending', 'reviewing'))
        )
      )
    ),
    'activity', jsonb_build_object(
      'registered_users', (select count(*) from auth.users),
      'new_users_24h', (select count(*) from auth.users where created_at >= now() - interval '24 hours'),
      'property_views_24h', (select count(*) from public.rental_property_views where viewed_at >= now() - interval '24 hours'),
      'service_requests_24h', (select count(*) from public.service_requests where created_at >= now() - interval '24 hours')
    ),
    'payments', (
      select jsonb_build_object(
        'pending', count(*) filter (where status = 'pending'),
        'paid_30d', count(*) filter (where status = 'paid' and paid_at >= now() - interval '30 days'),
        'failed_30d', count(*) filter (where status = 'failed' and created_at >= now() - interval '30 days'),
        'revenue_30d_kes', coalesce(sum(amount_kes) filter (
          where status = 'paid' and paid_at >= now() - interval '30 days'
        ), 0),
        'active_subscriptions', (select count(*) from public.subscriptions where active_until > now())
      )
      from (
        select status, amount_kes, paid_at, created_at from public.mpesa_payments
        union all
        select status, amount_kes, paid_at, created_at from public.pesapal_subscription_payments
        union all
        select status, amount_kes, paid_at, created_at from public.rental_promotion_payments
        union all
        select status, amount_kes, paid_at, created_at from public.keja_order_mpesa_payments
      ) as recent_payment_events
    )
  );
end;
$$;

revoke all on function public.admin_platform_monitoring() from public, anon, authenticated;
grant execute on function public.admin_platform_monitoring() to authenticated;

notify pgrst, 'reload schema';
