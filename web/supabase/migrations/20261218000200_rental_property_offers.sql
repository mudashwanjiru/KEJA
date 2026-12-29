create table if not exists public.rental_property_offers (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.rental_properties(id) on delete cascade,
  tenant_id uuid not null references auth.users(id) on delete cascade,
  proposed_rent numeric(12, 2) not null check (proposed_rent > 0),
  desired_move_in date not null,
  message text not null default '' check (char_length(btrim(message)) <= 1000),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined')),
  created_at timestamptz not null default now()
);

create unique index if not exists rental_property_offers_one_pending_idx
  on public.rental_property_offers (property_id, tenant_id)
  where status = 'pending';

create index if not exists rental_property_offers_participant_created_idx
  on public.rental_property_offers (tenant_id, created_at desc);

alter table public.rental_property_offers enable row level security;
revoke all on public.rental_property_offers from public, anon, authenticated;
grant select (id, property_id, proposed_rent, desired_move_in, message, status, created_at)
  on public.rental_property_offers to authenticated;
grant insert (property_id, tenant_id, proposed_rent, desired_move_in, message)
  on public.rental_property_offers to authenticated;
grant update (status) on public.rental_property_offers to authenticated;

drop policy if exists rental_property_offers_read_participants on public.rental_property_offers;
create policy rental_property_offers_read_participants
  on public.rental_property_offers for select to authenticated
  using (
    tenant_id = (select auth.uid())
    or exists (
      select 1 from public.rental_properties p
      where p.id = property_id and p.owner_id = (select auth.uid())
    )
  );

drop policy if exists rental_property_offers_insert_tenant on public.rental_property_offers;
create policy rental_property_offers_insert_tenant
  on public.rental_property_offers for insert to authenticated
  with check (
    tenant_id = (select auth.uid())
    and status = 'pending'
    and desired_move_in >= current_date
    and exists (
      select 1 from public.rental_properties p
      where p.id = property_id
        and p.listing_type = 'rent'
        and p.listing_status in ('available', 'available_soon')
        and p.verification_status = 'verified'
        and p.owner_id <> (select auth.uid())
    )
  );

drop policy if exists rental_property_offers_update_owner on public.rental_property_offers;
create policy rental_property_offers_update_owner
  on public.rental_property_offers for update to authenticated
  using (
    status = 'pending'
    and exists (
      select 1 from public.rental_properties p
      where p.id = property_id and p.owner_id = (select auth.uid())
    )
  )
  with check (
    status in ('accepted', 'declined')
    and exists (
      select 1 from public.rental_properties p
      where p.id = property_id and p.owner_id = (select auth.uid())
    )
  );

create or replace function private.notify_rental_property_offer()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  property_owner uuid;
  property_title text;
  recipient uuid;
  notification_kind text;
  notification_body text;
begin
  select owner_id, title into property_owner, property_title
  from public.rental_properties where id = new.property_id;

  if tg_op = 'INSERT' then
    recipient := property_owner;
    notification_kind := 'rental_offer_received';
    notification_body := 'A renter submitted a rent offer for "' || property_title || '". Review it in your offers.';
  elsif new.status is distinct from old.status then
    recipient := new.tenant_id;
    notification_kind := 'rental_offer_update';
    notification_body := 'Your rent offer for "' || property_title || '" was ' || new.status || '.';
  else
    return new;
  end if;

  insert into public.platform_notifications (user_id, kind, body, property_id)
  values (recipient, notification_kind, notification_body, new.property_id);
  return new;
end;
$$;

revoke all on function private.notify_rental_property_offer() from public, anon, authenticated;
drop trigger if exists rental_property_offer_notification on public.rental_property_offers;
create trigger rental_property_offer_notification
  after insert or update of status on public.rental_property_offers
  for each row execute function private.notify_rental_property_offer();
