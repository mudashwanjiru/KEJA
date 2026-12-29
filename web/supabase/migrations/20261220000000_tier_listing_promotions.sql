alter table public.subscriptions
  add column if not exists current_period_start timestamptz;

update public.subscriptions
set current_period_start = greatest(created_at, active_until - interval '1 month')
where current_period_start is null;

alter table public.subscriptions
  alter column current_period_start set not null;

alter table public.stalls
  add column if not exists featured_until timestamptz;

grant select (featured_until) on public.stalls to anon, authenticated;

create index if not exists stalls_featured_idx
  on public.stalls (featured_until desc)
  where featured_until is not null;

create table if not exists public.subscription_promotion_claims (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  period_start timestamptz not null,
  listing_type text not null check (listing_type in ('property', 'stall')),
  listing_id uuid not null,
  created_at timestamptz not null default now(),
  unique (user_id, period_start, listing_type, listing_id)
);

create index if not exists subscription_promotion_claims_period_idx
  on public.subscription_promotion_claims (user_id, period_start);

alter table public.subscription_promotion_claims enable row level security;
revoke all on public.subscription_promotion_claims from public, anon, authenticated;
grant select on public.subscription_promotion_claims to authenticated;

drop policy if exists subscription_promotion_claims_read_self
  on public.subscription_promotion_claims;
create policy subscription_promotion_claims_read_self
  on public.subscription_promotion_claims
  for select to authenticated
  using (user_id = (select auth.uid()));

create or replace function public.get_subscription_promotion_balance()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  subscription_row public.subscriptions%rowtype;
  monthly_allowance integer := 0;
  used_count integer := 0;
begin
  if auth.uid() is null then
    raise exception 'Sign in to check promotion benefits';
  end if;

  select *
  into subscription_row
  from public.subscriptions
  where user_id = auth.uid();

  if not found then
    return jsonb_build_object(
      'plan', null,
      'allowance', 0,
      'used', 0,
      'remaining', 0,
      'period_start', null
    );
  end if;

  if subscription_row.active_until > now() then
    monthly_allowance := case subscription_row.plan
      when 'pro' then 1
      when 'premier' then 3
      else 0
    end;
  end if;

  select count(*)::integer
  into used_count
  from public.subscription_promotion_claims
  where user_id = auth.uid()
    and period_start = subscription_row.current_period_start;

  return jsonb_build_object(
    'plan', subscription_row.plan,
    'allowance', monthly_allowance,
    'used', used_count,
    'remaining', greatest(monthly_allowance - used_count, 0),
    'period_start', subscription_row.current_period_start
  );
end;
$$;

revoke all on function public.get_subscription_promotion_balance() from public, anon;
grant execute on function public.get_subscription_promotion_balance() to authenticated;

create or replace function public.claim_subscription_listing_promotion(
  p_listing_type text,
  p_listing_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
  subscription_row public.subscriptions%rowtype;
  monthly_allowance integer;
  used_count integer;
  featured_expiry timestamptz;
begin
  if actor_id is null then
    raise exception 'Sign in to use an included promotion';
  end if;

  if p_listing_type is null
    or p_listing_type not in ('property', 'stall')
    or p_listing_id is null then
    raise exception 'Choose a valid listing to promote';
  end if;

  select *
  into subscription_row
  from public.subscriptions
  where user_id = actor_id
  for update;

  if not found then
    raise exception 'An active paid subscription is required for included promotions';
  end if;
  if subscription_row.active_until <= now() then
    raise exception 'An active paid subscription is required for included promotions';
  end if;

  monthly_allowance := case subscription_row.plan
    when 'pro' then 1
    when 'premier' then 3
    else 0
  end;
  if monthly_allowance = 0 then
    raise exception 'Included promotions are available on Pro and Premier';
  end if;

  select count(*)::integer
  into used_count
  from public.subscription_promotion_claims
  where user_id = actor_id
    and period_start = subscription_row.current_period_start;

  if used_count >= monthly_allowance then
    raise exception 'No included promotion boosts remain this subscription month';
  end if;

  if exists (
    select 1
    from public.subscription_promotion_claims
    where user_id = actor_id
      and period_start = subscription_row.current_period_start
      and listing_type = p_listing_type
      and listing_id = p_listing_id
  ) then
    raise exception 'This listing has already used an included boost this subscription month';
  end if;

  if p_listing_type = 'property' then
    update public.rental_properties
    set featured_until = greatest(coalesce(featured_until, now()), now()) + interval '30 days'
    where id = p_listing_id
      and owner_id = actor_id
      and verification_status = 'verified'
      and listing_status in ('available', 'available_soon')
    returning featured_until into featured_expiry;
  else
    update public.stalls
    set featured_until = greatest(coalesce(featured_until, now()), now()) + interval '30 days'
    where id = p_listing_id
      and owner_id = actor_id
      and review_status = 'approved'
      and status = 'vacant'
    returning featured_until into featured_expiry;
  end if;

  if featured_expiry is null then
    raise exception 'Only your approved, available listing can be promoted';
  end if;

  insert into public.subscription_promotion_claims (
    user_id,
    period_start,
    listing_type,
    listing_id
  )
  values (
    actor_id,
    subscription_row.current_period_start,
    p_listing_type,
    p_listing_id
  );

  return jsonb_build_object(
    'featured_until', featured_expiry,
    'remaining', monthly_allowance - used_count - 1
  );
end;
$$;

revoke all on function public.claim_subscription_listing_promotion(text, uuid)
  from public, anon;
grant execute on function public.claim_subscription_listing_promotion(text, uuid)
  to authenticated;

create or replace function public.start_free_month_trial(p_user_id uuid)
returns timestamptz
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  trial_expiry timestamptz;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Only the subscription service can start a free month';
  end if;

  insert into public.subscriptions (
    user_id,
    active_until,
    plan,
    free_month_used_at,
    current_period_start
  )
  values (p_user_id, now() + interval '1 month', 'starter', now(), now())
  on conflict (user_id) do nothing
  returning active_until into trial_expiry;

  if trial_expiry is null then
    raise exception 'The free month is unavailable for this account';
  end if;

  return trial_expiry;
end;
$$;

revoke all on function public.start_free_month_trial(uuid) from public, anon, authenticated;
grant execute on function public.start_free_month_trial(uuid) to service_role;

create or replace function public.apply_verified_mpesa_payment(
  p_checkout_request_id text,
  p_result_code text,
  p_amount_kes integer,
  p_phone_number text,
  p_receipt_number text
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  payment_row public.mpesa_payments%rowtype;
begin
  select *
  into payment_row
  from public.mpesa_payments
  where checkout_request_id = p_checkout_request_id
  for update;

  if not found then
    raise exception 'Payment request not found';
  end if;

  if payment_row.status <> 'pending' then
    return;
  end if;

  if p_result_code = '0' then
    if p_amount_kes is null
      or p_phone_number is null
      or p_receipt_number is null
      or p_amount_kes <> payment_row.amount_kes
      or p_phone_number <> payment_row.phone_number
      or p_receipt_number !~ '^[A-Z0-9]{8,12}$' then
      raise exception 'Verified payment details do not match request';
    end if;

    update public.mpesa_payments
    set status = 'paid',
        mpesa_receipt_number = p_receipt_number,
        paid_at = now()
    where id = payment_row.id;

    insert into public.subscriptions as existing_subscription (
      user_id,
      active_until,
      plan,
      free_month_used_at,
      current_period_start
    )
    values (payment_row.user_id, now() + interval '1 month', payment_row.plan, now(), now())
    on conflict (user_id) do update
    set active_until = greatest(existing_subscription.active_until, now()) + interval '1 month',
        plan = excluded.plan,
        free_month_used_at = coalesce(existing_subscription.free_month_used_at, now()),
        current_period_start = now();
  else
    update public.mpesa_payments
    set status = 'failed'
    where id = payment_row.id;
  end if;
end;
$$;

revoke all on function public.apply_verified_mpesa_payment(text, text, integer, text, text)
  from public, anon, authenticated;
grant execute on function public.apply_verified_mpesa_payment(text, text, integer, text, text)
  to service_role;

create or replace function public.apply_verified_pesapal_subscription_payment(
  p_request_id uuid,
  p_payment_status text,
  p_amount numeric,
  p_currency text,
  p_payment_method text,
  p_confirmation_code text
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  payment_row public.pesapal_subscription_payments%rowtype;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Only the payment service can apply a verified Pesapal payment';
  end if;

  select *
  into payment_row
  from public.pesapal_subscription_payments
  where request_id = p_request_id
  for update;

  if not found then
    raise exception 'Pesapal payment request not found';
  end if;

  if payment_row.status <> 'pending' then
    return;
  end if;

  if upper(coalesce(p_payment_status, '')) = 'COMPLETED' then
    if p_amount is null
      or p_amount <> payment_row.amount_kes
      or upper(coalesce(p_currency, '')) <> payment_row.currency
      or nullif(btrim(p_confirmation_code), '') is null then
      raise exception 'Verified Pesapal payment details do not match request';
    end if;

    update public.pesapal_subscription_payments
    set status = 'paid',
        payment_method = nullif(btrim(p_payment_method), ''),
        confirmation_code = btrim(p_confirmation_code),
        payment_status_description = p_payment_status,
        paid_at = now()
    where id = payment_row.id;

    insert into public.subscriptions as existing_subscription (
      user_id,
      active_until,
      plan,
      free_month_used_at,
      current_period_start
    )
    values (payment_row.user_id, now() + interval '1 month', payment_row.plan, now(), now())
    on conflict (user_id) do update
    set active_until = greatest(existing_subscription.active_until, now()) + interval '1 month',
        plan = excluded.plan,
        free_month_used_at = coalesce(existing_subscription.free_month_used_at, now()),
        current_period_start = now();
  elsif upper(coalesce(p_payment_status, '')) in ('FAILED', 'INVALID', 'REVERSED', 'CANCELLED', 'CANCELED') then
    update public.pesapal_subscription_payments
    set status = 'failed',
        payment_status_description = p_payment_status
    where id = payment_row.id;
  end if;
end;
$$;

revoke all on function public.apply_verified_pesapal_subscription_payment(uuid, text, numeric, text, text, text)
  from public, anon, authenticated;
grant execute on function public.apply_verified_pesapal_subscription_payment(uuid, text, numeric, text, text, text)
  to service_role;

notify pgrst, 'reload schema';
