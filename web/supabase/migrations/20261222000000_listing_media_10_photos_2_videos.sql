create or replace function private.enforce_rental_property_media_limit()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  photo_count integer;
  video_count integer;
  media_count integer;
begin
  perform 1
  from public.rental_properties
  where id = new.property_id
  for update;
  if not found then
    raise exception 'Property not found';
  end if;

  select
    count(*) filter (where media_type = 'image'),
    count(*) filter (where media_type = 'video'),
    count(*)
  into photo_count, video_count, media_count
  from public.rental_property_media
  where property_id = new.property_id;

  if media_count >= 12 then
    raise exception 'A property can have no more than 12 media files';
  end if;
  if new.media_type = 'image' and photo_count >= 10 then
    raise exception 'A property can have no more than 10 photos';
  end if;
  if new.media_type = 'video' and video_count >= 2 then
    raise exception 'A property can have no more than 2 videos';
  end if;

  return new;
end;
$$;

create or replace function private.enforce_stall_media_limit()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  photo_count integer;
  video_count integer;
  media_count integer;
begin
  perform 1
  from public.stalls
  where id = new.stall_id
  for update;
  if not found then
    raise exception 'Stall not found';
  end if;

  select
    count(*) filter (where media_type = 'image'),
    count(*) filter (where media_type = 'video'),
    count(*)
  into photo_count, video_count, media_count
  from public.stall_media
  where stall_id = new.stall_id;

  if media_count >= 12 then
    raise exception 'A stall can have no more than 12 media files';
  end if;
  if new.media_type = 'image' and photo_count >= 10 then
    raise exception 'A stall can have no more than 10 photos';
  end if;
  if new.media_type = 'video' and video_count >= 2 then
    raise exception 'A stall can have no more than 2 videos';
  end if;

  return new;
end;
$$;

notify pgrst, 'reload schema';
