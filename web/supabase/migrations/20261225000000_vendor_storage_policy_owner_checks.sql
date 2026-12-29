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
        and p.status = 'pending'
        and private.is_active_subscription(p.owner_id)
    );
$$;

create or replace function private.can_read_vendor_update_media(p_storage_path text)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1
    from public.vendor_post_media m
    join public.vendor_posts p on p.id = m.post_id
    where m.storage_path = p_storage_path
      and (
        (p.status = 'approved' and private.is_active_subscription(p.owner_id))
        or p.owner_id = auth.uid()
        or private.current_user_is_stall_reviewer()
      )
  );
$$;

revoke all on function private.can_upload_vendor_update_media(text)
  from public, anon, authenticated;
grant execute on function private.can_upload_vendor_update_media(text)
  to authenticated;

revoke all on function private.can_read_vendor_update_media(text)
  from public, anon, authenticated;
grant execute on function private.can_read_vendor_update_media(text)
  to anon, authenticated;

drop policy if exists vendor_updates_upload_own_pending_post on storage.objects;
create policy vendor_updates_upload_own_pending_post
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'vendor-updates'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and private.can_upload_vendor_update_media(name)
  );

drop policy if exists vendor_updates_read_authorized_media on storage.objects;
create policy vendor_updates_read_authorized_media
  on storage.objects
  for select
  to anon, authenticated
  using (
    bucket_id = 'vendor-updates'
    and private.can_read_vendor_update_media(name)
  );

notify pgrst, 'reload schema';
