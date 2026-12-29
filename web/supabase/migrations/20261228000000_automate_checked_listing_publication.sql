alter table public.rental_properties
  add column if not exists auto_published_at timestamptz;
alter table public.stalls
  add column if not exists auto_published_at timestamptz;
alter table public.service_providers
  add column if not exists auto_published_at timestamptz;
alter table public.vendor_posts
  add column if not exists auto_published_at timestamptz;
alter table public.property_jobs
  add column if not exists auto_published_at timestamptz;
alter table public.keja_directory_listings
  add column if not exists auto_published_at timestamptz;
alter table public.neighborhood_places
  add column if not exists auto_published_at timestamptz;
alter table public.neighborhood_notices
  add column if not exists auto_published_at timestamptz;

grant select (auto_published_at) on public.rental_properties to anon, authenticated;
grant select (auto_published_at) on public.stalls to anon, authenticated;
grant select (auto_published_at) on public.service_providers to anon, authenticated;
grant select (auto_published_at) on public.vendor_posts to anon, authenticated;
grant select (auto_published_at) on public.property_jobs to anon, authenticated;
grant select (auto_published_at) on public.keja_directory_listings to anon, authenticated;
grant select (auto_published_at) on public.neighborhood_places to anon, authenticated;
grant select (auto_published_at) on public.neighborhood_notices to anon, authenticated;

create or replace function private.auto_publish_rental_property()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if private.is_platform_admin() then
    new.auto_published_at := null;
    return new;
  end if;

  if new.owner_id = auth.uid()
    and private.is_active_subscription(new.owner_id)
    and new.listing_status in ('available', 'available_soon', 'occupied')
    and not exists (
      select 1
      from public.rental_properties p
      where p.id <> new.id
        and p.owner_id = new.owner_id
        and lower(btrim(p.title)) = lower(btrim(new.title))
        and lower(btrim(p.location_label)) = lower(btrim(new.location_label))
        and p.listing_type = new.listing_type
        and p.property_type = new.property_type
        and p.monthly_rent is not distinct from new.monthly_rent
        and p.sale_price is not distinct from new.sale_price
        and p.nightly_price is not distinct from new.nightly_price
    )
  then
    new.verification_status := 'verified';
    new.auto_published_at := now();
  else
    new.verification_status := 'pending';
    new.auto_published_at := null;
  end if;
  return new;
end;
$$;

revoke all on function private.auto_publish_rental_property() from public, anon, authenticated;
drop trigger if exists rental_property_auto_publish on public.rental_properties;
create trigger rental_property_auto_publish
  before insert on public.rental_properties
  for each row execute function private.auto_publish_rental_property();

create or replace function private.guard_rental_property_verification()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  new.auto_published_at := old.auto_published_at;
  if new.verification_status is distinct from old.verification_status then
    if not private.is_platform_admin() then
      raise exception 'Only an administrator can change property verification status';
    end if;
    new.auto_published_at := null;
  end if;
  return new;
end;
$$;

create or replace function private.auto_publish_stall()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if private.is_platform_admin() then
    new.auto_published_at := null;
    return new;
  end if;

  if new.owner_id = auth.uid()
    and private.is_active_subscription(new.owner_id)
    and new.status = 'vacant'
    and char_length(btrim(new.stall_number)) between 1 and 80
    and new.monthly_rent > 0
    and nullif(btrim(new.location_label), '') is not null
    and nullif(btrim(new.county), '') is not null
    and nullif(btrim(new.town), '') is not null
    and not exists (
      select 1
      from public.stalls s
      where s.id <> new.id
        and s.owner_id = new.owner_id
        and lower(btrim(s.stall_number)) = lower(btrim(new.stall_number))
        and lower(btrim(s.location_label)) = lower(btrim(new.location_label))
        and lower(btrim(s.county)) = lower(btrim(new.county))
        and lower(btrim(s.town)) = lower(btrim(new.town))
    )
  then
    new.review_status := 'approved';
    new.auto_published_at := now();
  else
    new.review_status := 'pending';
    new.auto_published_at := null;
  end if;
  return new;
end;
$$;

revoke all on function private.auto_publish_stall() from public, anon, authenticated;
drop trigger if exists stall_auto_publish on public.stalls;
create trigger stall_auto_publish
  before insert on public.stalls
  for each row execute function private.auto_publish_stall();

drop policy if exists stalls_public_pending_insert on public.stalls;
drop policy if exists stalls_landlord_pending_insert on public.stalls;
drop policy if exists stalls_landlord_insert on public.stalls;
drop policy if exists stalls_public_insert on public.stalls;
drop policy if exists stalls_insert_guard on public.stalls;
drop policy if exists stalls_subscriber_pending_insert on public.stalls;
drop policy if exists stalls_subscriber_insert on public.stalls;
drop policy if exists stalls_subscription_insert_guard on public.stalls;

create policy stalls_subscriber_insert
  on public.stalls
  for insert
  to authenticated
  with check (
    owner_id = (select auth.uid())
    and property_id is null
    and review_status in ('pending', 'approved')
    and status = 'vacant'
    and char_length(btrim(stall_number)) between 1 and 80
    and monthly_rent > 0
    and (size_sqft is null or size_sqft >= 0)
    and exists (
      select 1 from public.subscriptions
      where user_id = (select auth.uid())
        and active_until > now()
    )
  );

create policy stalls_subscription_insert_guard
  on public.stalls
  as restrictive
  for insert
  to authenticated
  with check (
    owner_id = (select auth.uid())
    and property_id is null
    and review_status in ('pending', 'approved')
    and status = 'vacant'
    and char_length(btrim(stall_number)) between 1 and 80
    and monthly_rent > 0
    and (size_sqft is null or size_sqft >= 0)
    and exists (
      select 1 from public.subscriptions
      where user_id = (select auth.uid())
        and active_until > now()
    )
  );

drop policy if exists stalls_reviewer_update on public.stalls;
create policy stalls_reviewer_update
  on public.stalls
  for update
  to authenticated
  using (
    review_status in ('pending', 'approved')
    and private.current_user_is_stall_reviewer()
  )
  with check (
    review_status in ('approved', 'rejected')
    and private.current_user_is_stall_reviewer()
  );

drop policy if exists stalls_reviewer_update_guard on public.stalls;
create policy stalls_reviewer_update_guard
  on public.stalls
  as restrictive
  for update
  to authenticated
  using (
    review_status in ('pending', 'approved')
    and private.current_user_is_stall_reviewer()
  )
  with check (
    review_status in ('approved', 'rejected')
    and private.current_user_is_stall_reviewer()
  );

create or replace function private.clear_stall_auto_publication_on_review()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  new.auto_published_at := old.auto_published_at;
  if new.review_status is distinct from old.review_status then
    new.auto_published_at := null;
  end if;
  return new;
end;
$$;

revoke all on function private.clear_stall_auto_publication_on_review() from public, anon, authenticated;
drop trigger if exists stall_clear_auto_publication_on_review on public.stalls;
create trigger stall_clear_auto_publication_on_review
  before update on public.stalls
  for each row execute function private.clear_stall_auto_publication_on_review();

create or replace function private.auto_publish_service_provider()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if private.is_platform_admin() then
    new.auto_published_at := null;
    return new;
  end if;

  if new.user_id = auth.uid()
    and not exists (
      select 1
      from public.service_providers p
      where p.id <> new.id
        and lower(btrim(p.business_name)) = lower(btrim(new.business_name))
        and lower(btrim(p.county)) = lower(btrim(new.county))
        and lower(btrim(p.town)) = lower(btrim(new.town))
        and p.contact_phone = new.contact_phone
    )
  then
    new.verification_status := 'verified';
    new.auto_published_at := now();
  else
    new.verification_status := 'pending';
    new.auto_published_at := null;
  end if;
  return new;
end;
$$;

revoke all on function private.auto_publish_service_provider() from public, anon, authenticated;
drop trigger if exists service_provider_auto_publish on public.service_providers;
create trigger service_provider_auto_publish
  before insert on public.service_providers
  for each row execute function private.auto_publish_service_provider();

drop policy if exists service_providers_insert_self on public.service_providers;
create policy service_providers_insert_self
  on public.service_providers
  for insert
  to authenticated
  with check (
    user_id = (select auth.uid())
    and verification_status in ('pending', 'verified')
  );

create or replace function private.protect_service_provider_verification()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  profile_changed boolean;
begin
  new.auto_published_at := old.auto_published_at;
  if private.is_platform_admin() then
    if new.verification_status is distinct from old.verification_status then
      new.auto_published_at := null;
    end if;
  else
    if new.verification_status is distinct from old.verification_status then
      raise exception 'Only an administrator can change provider verification status';
    end if;

    profile_changed :=
      new.business_name is distinct from old.business_name
      or new.category is distinct from old.category
      or new.description is distinct from old.description
      or new.contact_phone is distinct from old.contact_phone
      or new.county is distinct from old.county
      or new.town is distinct from old.town
      or new.service_areas is distinct from old.service_areas
      or new.starting_price is distinct from old.starting_price
      or new.years_experience is distinct from old.years_experience;

    if profile_changed and old.verification_status in ('verified', 'pending') then
      if exists (
        select 1
        from public.service_providers p
        where p.id <> new.id
          and lower(btrim(p.business_name)) = lower(btrim(new.business_name))
          and lower(btrim(p.county)) = lower(btrim(new.county))
          and lower(btrim(p.town)) = lower(btrim(new.town))
          and p.contact_phone = new.contact_phone
      ) then
        new.verification_status := 'pending';
        new.auto_published_at := null;
      else
        new.verification_status := 'verified';
        new.auto_published_at := now();
      end if;
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

create or replace function private.auto_publish_vendor_post()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if private.is_platform_admin() then
    new.auto_published_at := null;
    return new;
  end if;

  if new.owner_id = auth.uid()
    and char_length(btrim(new.body)) between 1 and 2000
    and not exists (
      select 1
      from public.vendor_posts p
      where p.id <> new.id
        and p.owner_id = new.owner_id
        and p.stall_id is not distinct from new.stall_id
        and lower(btrim(p.body)) = lower(btrim(new.body))
    )
  then
    new.status := 'approved';
    new.auto_published_at := now();
  else
    new.status := 'pending';
    new.auto_published_at := null;
  end if;
  return new;
end;
$$;

revoke all on function private.auto_publish_vendor_post() from public, anon, authenticated;
drop trigger if exists vendor_post_auto_publish on public.vendor_posts;
create trigger vendor_post_auto_publish
  before insert on public.vendor_posts
  for each row execute function private.auto_publish_vendor_post();

drop policy if exists vendor_posts_insert_subscriber on public.vendor_posts;
create policy vendor_posts_insert_subscriber
  on public.vendor_posts
  for insert
  to authenticated
  with check (
    owner_id = (select auth.uid())
    and status in ('pending', 'approved')
    and exists (
      select 1 from public.subscriptions
      where user_id = (select auth.uid())
        and active_until > now()
    )
  );

drop policy if exists vendor_posts_insert_guard on public.vendor_posts;
create policy vendor_posts_insert_guard
  on public.vendor_posts
  as restrictive
  for insert
  to authenticated
  with check (
    owner_id = (select auth.uid())
    and status in ('pending', 'approved')
    and char_length(btrim(body)) between 1 and 2000
    and exists (
      select 1 from public.subscriptions
      where user_id = (select auth.uid())
        and active_until > now()
    )
  );

drop policy if exists vendor_posts_delete_own_pending on public.vendor_posts;
create policy vendor_posts_delete_own_pending
  on public.vendor_posts
  for delete
  to authenticated
  using (
    owner_id = (select auth.uid())
    and (status = 'pending' or auto_published_at is not null)
  );

drop policy if exists vendor_post_media_insert_subscriber on public.vendor_post_media;
create policy vendor_post_media_insert_subscriber
  on public.vendor_post_media
  for insert
  to authenticated
  with check (
    owner_id = (select auth.uid())
    and exists (
      select 1 from public.vendor_posts p
      where p.id = post_id
        and p.owner_id = (select auth.uid())
        and p.status in ('pending', 'approved')
    )
  );

drop policy if exists vendor_post_media_insert_guard on public.vendor_post_media;
create policy vendor_post_media_insert_guard
  on public.vendor_post_media
  as restrictive
  for insert
  to authenticated
  with check (
    owner_id = (select auth.uid())
    and file_size_bytes between 1 and 52428800
    and mime_type in ('image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm')
    and ((media_type = 'image' and mime_type like 'image/%')
      or (media_type = 'video' and mime_type like 'video/%'))
    and exists (
      select 1 from public.vendor_posts p
      where p.id = post_id
        and p.owner_id = (select auth.uid())
        and p.status in ('pending', 'approved')
    )
  );

drop policy if exists vendor_post_media_delete_own_pending on public.vendor_post_media;
create policy vendor_post_media_delete_own_pending
  on public.vendor_post_media
  for delete
  to authenticated
  using (
    owner_id = (select auth.uid())
    and exists (
      select 1 from public.vendor_posts p
      where p.id = post_id
        and (p.status = 'pending' or p.auto_published_at is not null)
    )
  );

create or replace function private.clear_vendor_auto_publication_on_review()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  new.auto_published_at := old.auto_published_at;
  if new.status is distinct from old.status then
    new.auto_published_at := null;
  end if;
  return new;
end;
$$;

revoke all on function private.clear_vendor_auto_publication_on_review() from public, anon, authenticated;
drop trigger if exists vendor_post_clear_auto_publication_on_review on public.vendor_posts;
create trigger vendor_post_clear_auto_publication_on_review
  before update on public.vendor_posts
  for each row execute function private.clear_vendor_auto_publication_on_review();

create or replace function private.can_upload_vendor_update_media(p_storage_path text)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select auth.uid() is not null
    and exists (
      select 1
      from public.vendor_post_media m
      join public.vendor_posts p on p.id = m.post_id
      where m.storage_path = p_storage_path
        and m.owner_id = auth.uid()
        and p.owner_id = auth.uid()
        and p.status in ('pending', 'approved')
        and private.is_active_subscription(p.owner_id)
    );
$$;

create or replace function private.auto_publish_property_job()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if private.is_platform_admin() then
    new.auto_published_at := null;
    return new;
  end if;

  if new.owner_id = auth.uid()
    and char_length(btrim(new.title)) between 5 and 120
    and char_length(btrim(new.description)) between 20 and 3000
    and not exists (
      select 1
      from public.property_jobs j
      where j.id <> new.id
        and j.owner_id = new.owner_id
        and lower(btrim(j.title)) = lower(btrim(new.title))
        and lower(btrim(j.description)) = lower(btrim(new.description))
        and lower(btrim(j.county)) = lower(btrim(new.county))
        and lower(btrim(j.town)) = lower(btrim(new.town))
    )
  then
    new.status := 'open';
    new.auto_published_at := now();
  else
    new.status := 'pending';
    new.auto_published_at := null;
  end if;
  return new;
end;
$$;

revoke all on function private.auto_publish_property_job() from public, anon, authenticated;
drop trigger if exists property_job_auto_publish on public.property_jobs;
create trigger property_job_auto_publish
  before insert on public.property_jobs
  for each row execute function private.auto_publish_property_job();

drop policy if exists property_jobs_create_pending on public.property_jobs;
create policy property_jobs_create_pending
  on public.property_jobs
  for insert
  to authenticated
  with check (
    owner_id = (select auth.uid())
    and status in ('pending', 'open')
  );

create or replace function private.protect_property_job_status()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  new.auto_published_at := old.auto_published_at;
  if new.status is distinct from old.status and not private.is_platform_admin() then
    if not (old.owner_id = auth.uid() and old.status = 'open' and new.status = 'closed') then
      raise exception 'Only administrators can approve or reject property job listings';
    end if;
  elsif private.is_platform_admin() and new.status is distinct from old.status then
    new.auto_published_at := null;
  end if;

  if not private.is_platform_admin() and (
    new.title is distinct from old.title
    or new.category is distinct from old.category
    or new.employment_type is distinct from old.employment_type
    or new.description is distinct from old.description
    or new.county is distinct from old.county
    or new.town is distinct from old.town
    or new.pay_min is distinct from old.pay_min
    or new.pay_max is distinct from old.pay_max
  ) then
    new.status := 'pending';
    new.auto_published_at := null;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

create or replace function private.protect_keja_directory_listing()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if tg_op = 'UPDATE' then
    new.auto_published_at := old.auto_published_at;
  end if;
  if private.is_platform_admin() then
    if tg_op = 'UPDATE' and new.status is distinct from old.status then
      new.auto_published_at := null;
    end if;
  elsif tg_op = 'INSERT' then
    if exists (
      select 1
      from public.keja_directory_listings l
      where l.id <> new.id
        and l.owner_id = new.owner_id
        and l.department = new.department
        and lower(btrim(l.title)) = lower(btrim(new.title))
        and lower(btrim(l.category)) = lower(btrim(new.category))
        and lower(btrim(l.county)) = lower(btrim(new.county))
        and lower(btrim(l.town)) = lower(btrim(new.town))
        and l.contact_phone = new.contact_phone
    ) then
      new.status := 'pending';
      new.auto_published_at := null;
    else
      new.status := 'approved';
      new.auto_published_at := now();
    end if;
  else
    if new.status is distinct from old.status then
      raise exception 'Only an administrator can moderate directory listings';
    end if;
    if new.department is distinct from old.department
      or new.title is distinct from old.title
      or new.category is distinct from old.category
      or new.description is distinct from old.description
      or new.county is distinct from old.county
      or new.town is distinct from old.town
      or new.contact_name is distinct from old.contact_name
      or new.contact_phone is distinct from old.contact_phone
      or new.price is distinct from old.price
      or new.price_unit is distinct from old.price_unit
      or new.website_url is distinct from old.website_url
      or new.stock_quantity is distinct from old.stock_quantity
    then
      if exists (
        select 1
        from public.keja_directory_listings l
        where l.id <> new.id
          and l.owner_id = new.owner_id
          and l.department = new.department
          and lower(btrim(l.title)) = lower(btrim(new.title))
          and lower(btrim(l.category)) = lower(btrim(new.category))
          and lower(btrim(l.county)) = lower(btrim(new.county))
          and lower(btrim(l.town)) = lower(btrim(new.town))
          and l.contact_phone = new.contact_phone
      ) then
        new.status := 'pending';
        new.auto_published_at := null;
      else
        new.status := 'approved';
        new.auto_published_at := now();
      end if;
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop policy if exists keja_directory_submit_self on public.keja_directory_listings;
create policy keja_directory_submit_self
  on public.keja_directory_listings
  for insert
  to authenticated
  with check (
    owner_id = (select auth.uid())
    and status in ('pending', 'approved')
  );

create or replace function private.auto_publish_neighborhood_place()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if private.is_platform_admin() then
    new.auto_published_at := null;
    return new;
  end if;

  if exists (
    select 1
    from public.neighborhood_places p
    where p.id <> new.id
      and p.submitted_by = new.submitted_by
      and lower(btrim(p.name)) = lower(btrim(new.name))
      and p.category = new.category
      and lower(btrim(p.county)) = lower(btrim(new.county))
      and lower(btrim(p.town)) = lower(btrim(new.town))
  ) then
    new.status := 'pending';
    new.auto_published_at := null;
  else
    new.status := 'approved';
    new.auto_published_at := now();
  end if;
  return new;
end;
$$;

revoke all on function private.auto_publish_neighborhood_place() from public, anon, authenticated;
drop trigger if exists neighborhood_place_auto_publish on public.neighborhood_places;
create trigger neighborhood_place_auto_publish
  before insert on public.neighborhood_places
  for each row execute function private.auto_publish_neighborhood_place();

drop policy if exists neighborhood_places_submit on public.neighborhood_places;
create policy neighborhood_places_submit
  on public.neighborhood_places
  for insert
  to authenticated
  with check (
    submitted_by = (select auth.uid())
    and status in ('pending', 'approved')
  );

create or replace function private.auto_publish_neighborhood_notice()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if private.is_platform_admin() then
    new.auto_published_at := null;
    return new;
  end if;

  if exists (
    select 1
    from public.neighborhood_notices n
    where n.id <> new.id
      and n.owner_id = new.owner_id
      and lower(btrim(n.title)) = lower(btrim(new.title))
      and lower(btrim(n.body)) = lower(btrim(new.body))
      and lower(btrim(n.county)) = lower(btrim(new.county))
      and lower(btrim(n.town)) = lower(btrim(new.town))
      and n.event_date is not distinct from new.event_date
  ) then
    new.status := 'pending';
    new.auto_published_at := null;
  else
    new.status := 'approved';
    new.auto_published_at := now();
  end if;
  return new;
end;
$$;

revoke all on function private.auto_publish_neighborhood_notice() from public, anon, authenticated;
drop trigger if exists neighborhood_notice_auto_publish on public.neighborhood_notices;
create trigger neighborhood_notice_auto_publish
  before insert on public.neighborhood_notices
  for each row execute function private.auto_publish_neighborhood_notice();

drop policy if exists neighborhood_notices_submit on public.neighborhood_notices;
create policy neighborhood_notices_submit
  on public.neighborhood_notices
  for insert
  to authenticated
  with check (
    owner_id = (select auth.uid())
    and status in ('pending', 'approved')
  );

create or replace function private.clear_neighborhood_place_auto_publication_on_review()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  new.auto_published_at := old.auto_published_at;
  if new.status is distinct from old.status then
    new.auto_published_at := null;
  end if;
  return new;
end;
$$;

revoke all on function private.clear_neighborhood_place_auto_publication_on_review() from public, anon, authenticated;
drop trigger if exists neighborhood_place_clear_auto_publication_on_review on public.neighborhood_places;
create trigger neighborhood_place_clear_auto_publication_on_review
  before update on public.neighborhood_places
  for each row execute function private.clear_neighborhood_place_auto_publication_on_review();

create or replace function private.clear_neighborhood_notice_auto_publication_on_review()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  new.auto_published_at := old.auto_published_at;
  if new.status is distinct from old.status then
    new.auto_published_at := null;
  end if;
  return new;
end;
$$;

revoke all on function private.clear_neighborhood_notice_auto_publication_on_review() from public, anon, authenticated;
drop trigger if exists neighborhood_notice_clear_auto_publication_on_review on public.neighborhood_notices;
create trigger neighborhood_notice_clear_auto_publication_on_review
  before update on public.neighborhood_notices
  for each row execute function private.clear_neighborhood_notice_auto_publication_on_review();

notify pgrst, 'reload schema';
