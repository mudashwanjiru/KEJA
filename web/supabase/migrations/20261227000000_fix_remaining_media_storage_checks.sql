create or replace function private.can_upload_stall_media(p_storage_path text)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select auth.uid() is not null
    and exists (
      select 1
      from public.stall_media m
      join public.stalls s on s.id = m.stall_id
      where m.storage_path = p_storage_path
        and m.owner_id = auth.uid()
        and s.owner_id = auth.uid()
    );
$$;

create or replace function private.can_read_stall_media(p_storage_path text)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1
    from public.stall_media m
    join public.stalls s on s.id = m.stall_id
    where m.storage_path = p_storage_path
      and (
        m.owner_id = auth.uid()
        or (
          s.review_status = 'approved'
          and private.is_active_subscription(s.owner_id)
        )
      )
  );
$$;

create or replace function private.can_upload_public_post_media(p_storage_path text)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select auth.uid() is not null
    and exists (
      select 1
      from public.public_post_media m
      where m.storage_path = p_storage_path
        and m.owner_id = auth.uid()
        and private.can_manage_public_post_media(
          m.listing_id,
          m.provider_id,
          m.job_id,
          m.place_id,
          m.notice_id,
          m.owner_id
        )
    );
$$;

create or replace function private.can_read_public_post_media(p_storage_path text)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1
    from public.public_post_media m
    where m.storage_path = p_storage_path
      and private.can_view_public_post_media(
        m.listing_id,
        m.provider_id,
        m.job_id,
        m.place_id,
        m.notice_id,
        m.owner_id
      )
  );
$$;

revoke all on function private.can_upload_stall_media(text)
  from public, anon, authenticated;
grant execute on function private.can_upload_stall_media(text)
  to authenticated;
revoke all on function private.can_read_stall_media(text)
  from public, anon, authenticated;
grant execute on function private.can_read_stall_media(text)
  to anon, authenticated;

revoke all on function private.can_upload_public_post_media(text)
  from public, anon, authenticated;
grant execute on function private.can_upload_public_post_media(text)
  to authenticated;
revoke all on function private.can_read_public_post_media(text)
  from public, anon, authenticated;
grant execute on function private.can_read_public_post_media(text)
  to anon, authenticated;

drop policy if exists commercial_stall_media_upload_owner on storage.objects;
create policy commercial_stall_media_upload_owner
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'commercial-stall-media'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and private.can_upload_stall_media(name)
  );

drop policy if exists commercial_stall_media_read_visible on storage.objects;
create policy commercial_stall_media_read_visible
  on storage.objects
  for select
  to anon, authenticated
  using (
    bucket_id = 'commercial-stall-media'
    and private.can_read_stall_media(name)
  );

drop policy if exists public_post_media_upload_owner on storage.objects;
create policy public_post_media_upload_owner
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'public-post-media'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and private.can_upload_public_post_media(name)
  );

drop policy if exists public_post_media_read_visible on storage.objects;
create policy public_post_media_read_visible
  on storage.objects
  for select
  to anon, authenticated
  using (
    bucket_id = 'public-post-media'
    and private.can_read_public_post_media(name)
  );

notify pgrst, 'reload schema';
