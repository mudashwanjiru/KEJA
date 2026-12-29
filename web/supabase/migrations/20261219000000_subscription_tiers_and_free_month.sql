alter table public.subscriptions
  add column if not exists plan text not null default 'premier'
    check (plan in ('starter', 'pro', 'premier')),
  add column if not exists free_month_used_at timestamptz;

update public.subscriptions
set free_month_used_at = created_at
where free_month_used_at is null;

alter table public.mpesa_payments
  add column if not exists plan text not null default 'premier'
    check (plan in ('pro', 'premier'));

alter table public.mpesa_payments
  drop constraint if exists mpesa_payments_amount_kes_check;
alter table public.mpesa_payments
  drop constraint if exists mpesa_payments_plan_amount_check;
alter table public.mpesa_payments
  add constraint mpesa_payments_amount_kes_check
    check (amount_kes in (500, 1000)),
  add constraint mpesa_payments_plan_amount_check
    check ((plan = 'pro' and amount_kes = 500) or (plan = 'premier' and amount_kes = 1000));

alter table public.pesapal_subscription_payments
  add column if not exists plan text not null default 'premier'
    check (plan in ('pro', 'premier'));

alter table public.pesapal_subscription_payments
  drop constraint if exists pesapal_subscription_payments_amount_kes_check;
alter table public.pesapal_subscription_payments
  drop constraint if exists pesapal_subscription_payments_plan_amount_check;
alter table public.pesapal_subscription_payments
  add constraint pesapal_subscription_payments_amount_kes_check
    check (amount_kes in (500, 1000)),
  add constraint pesapal_subscription_payments_plan_amount_check
    check ((plan = 'pro' and amount_kes = 500) or (plan = 'premier' and amount_kes = 1000));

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

  insert into public.subscriptions (user_id, active_until, plan, free_month_used_at)
  values (p_user_id, now() + interval '1 month', 'starter', now())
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

    insert into public.subscriptions as existing_subscription
      (user_id, active_until, plan, free_month_used_at)
    values (payment_row.user_id, now() + interval '1 month', payment_row.plan, now())
    on conflict (user_id) do update
    set active_until = greatest(existing_subscription.active_until, now()) + interval '1 month',
        plan = excluded.plan,
        free_month_used_at = coalesce(existing_subscription.free_month_used_at, now());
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

    insert into public.subscriptions as existing_subscription
      (user_id, active_until, plan, free_month_used_at)
    values (payment_row.user_id, now() + interval '1 month', payment_row.plan, now())
    on conflict (user_id) do update
    set active_until = greatest(existing_subscription.active_until, now()) + interval '1 month',
        plan = excluded.plan,
        free_month_used_at = coalesce(existing_subscription.free_month_used_at, now());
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
