create or replace function private.auto_publish_rental_property()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if new.listing_status is null
    or new.listing_status not in ('available', 'available_soon', 'occupied') then
    raise exception 'Choose a valid property listing status before publishing';
  end if;
  new.verification_status := 'verified';
  new.auto_published_at := now();
  return new;
end;
$$;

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
  elsif old.verification_status = 'pending'
    and new.listing_status in ('available', 'available_soon', 'occupied') then
    new.verification_status := 'verified';
    new.auto_published_at := now();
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
  if new.status is distinct from 'vacant'
    or nullif(btrim(new.stall_number), '') is null
    or char_length(btrim(new.stall_number)) not between 1 and 80
    or new.monthly_rent <= 0
    or nullif(btrim(new.location_label), '') is null
    or nullif(btrim(new.county), '') is null
    or nullif(btrim(new.town), '') is null then
    raise exception 'Complete the stall number, rent, availability, and location before publishing';
  end if;
  new.review_status := 'approved';
  new.auto_published_at := now();
  return new;
end;
$$;

create or replace function private.auto_publish_service_provider()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  new.verification_status := 'verified';
  new.auto_published_at := now();
  return new;
end;
$$;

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

    if old.verification_status = 'pending' then
      new.verification_status := 'verified';
      new.auto_published_at := now();
    elsif profile_changed and old.verification_status = 'verified' then
      new.verification_status := 'verified';
      new.auto_published_at := now();
    end if;
  end if;
  if private.is_platform_admin()
    and old.verification_status = 'pending'
    and new.verification_status = old.verification_status then
    new.verification_status := 'verified';
    new.auto_published_at := now();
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
  new.status := 'approved';
  new.auto_published_at := now();
  return new;
end;
$$;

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
  elsif old.status = 'pending'
    and char_length(btrim(old.body)) between 1 and 2000 then
    new.status := 'approved';
    new.auto_published_at := now();
  end if;
  return new;
end;
$$;

create or replace function private.auto_publish_property_job()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if nullif(btrim(new.title), '') is null
    or char_length(btrim(new.title)) not between 5 and 120
    or nullif(btrim(new.description), '') is null
    or char_length(btrim(new.description)) not between 20 and 3000 then
    raise exception 'Complete the job title and description before publishing';
  end if;
  new.status := 'open';
  new.auto_published_at := now();
  return new;
end;
$$;

create or replace function private.protect_property_job_status()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  content_changed boolean;
begin
  new.auto_published_at := old.auto_published_at;
  if new.status is distinct from old.status and not private.is_platform_admin() then
    if not (old.owner_id = auth.uid() and old.status = 'open' and new.status = 'closed') then
      raise exception 'Only administrators can change property job listing status';
    end if;
  elsif private.is_platform_admin() and new.status is distinct from old.status then
    new.auto_published_at := null;
  end if;

  content_changed :=
    new.title is distinct from old.title
    or new.category is distinct from old.category
    or new.employment_type is distinct from old.employment_type
    or new.description is distinct from old.description
    or new.county is distinct from old.county
    or new.town is distinct from old.town
    or new.pay_min is distinct from old.pay_min
    or new.pay_max is distinct from old.pay_max;

  if old.status = 'pending' and new.status = old.status
    and nullif(btrim(new.title), '') is not null
    and char_length(btrim(new.title)) between 5 and 120
    and nullif(btrim(new.description), '') is not null
    and char_length(btrim(new.description)) between 20 and 3000 then
    new.status := 'open';
    new.auto_published_at := now();
  elsif not private.is_platform_admin() and content_changed and old.status in ('pending', 'open') then
    new.status := 'open';
    new.auto_published_at := now();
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
declare
  content_changed boolean;
begin
  if tg_op = 'INSERT' then
    new.status := 'approved';
    new.auto_published_at := now();
  else
    new.auto_published_at := old.auto_published_at;
    if old.status = 'pending' and new.status = old.status then
      new.status := 'approved';
      new.auto_published_at := now();
    elsif private.is_platform_admin() then
      if new.status is distinct from old.status then
        new.auto_published_at := null;
      end if;
    else
      if new.status is distinct from old.status then
        raise exception 'Only an administrator can moderate directory listings';
      end if;

      content_changed :=
        new.department is distinct from old.department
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
        or new.stock_quantity is distinct from old.stock_quantity;

      if content_changed and old.status in ('pending', 'approved') then
        new.status := 'approved';
        new.auto_published_at := now();
      end if;
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

create or replace function private.auto_publish_neighborhood_place()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  new.status := 'approved';
  new.auto_published_at := now();
  return new;
end;
$$;

create or replace function private.auto_publish_neighborhood_notice()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  new.status := 'approved';
  new.auto_published_at := now();
  return new;
end;
$$;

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
  elsif old.review_status = 'pending'
    and old.status = 'vacant'
    and char_length(btrim(old.stall_number)) between 1 and 80
    and old.monthly_rent > 0
    and nullif(btrim(old.location_label), '') is not null
    and nullif(btrim(old.county), '') is not null
    and nullif(btrim(old.town), '') is not null then
    new.review_status := 'approved';
    new.auto_published_at := now();
  end if;
  return new;
end;
$$;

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
  elsif old.status = 'pending' then
    new.status := 'approved';
    new.auto_published_at := now();
  end if;
  return new;
end;
$$;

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
  elsif old.status = 'pending' then
    new.status := 'approved';
    new.auto_published_at := now();
  end if;
  return new;
end;
$$;

update public.rental_properties
set auto_published_at = now()
where verification_status = 'pending'
  and listing_status in ('available', 'available_soon', 'occupied');

update public.stalls
set auto_published_at = now()
where review_status = 'pending'
  and status = 'vacant'
  and char_length(btrim(stall_number)) between 1 and 80
  and monthly_rent > 0
  and nullif(btrim(location_label), '') is not null
  and nullif(btrim(county), '') is not null
  and nullif(btrim(town), '') is not null;

update public.service_providers
set auto_published_at = now()
where verification_status = 'pending';

update public.vendor_posts
set auto_published_at = now()
where status = 'pending'
  and char_length(btrim(body)) between 1 and 2000;

update public.property_jobs
set auto_published_at = now(),
    updated_at = now()
where status = 'pending'
  and char_length(btrim(title)) between 5 and 120
  and char_length(btrim(description)) between 20 and 3000;

update public.keja_directory_listings
set auto_published_at = now(),
    updated_at = now()
where status = 'pending';

update public.neighborhood_places
set auto_published_at = now()
where status = 'pending';

update public.neighborhood_notices
set auto_published_at = now()
where status = 'pending';

notify pgrst, 'reload schema';
