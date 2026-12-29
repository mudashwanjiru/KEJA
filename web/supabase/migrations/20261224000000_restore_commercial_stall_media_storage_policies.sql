insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'commercial-stall-media',
  'commercial-stall-media',
  false,
  52428800,
  array['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm']
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists commercial_stall_media_upload_owner on storage.objects;
create policy commercial_stall_media_upload_owner
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'commercial-stall-media'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and exists (
      select 1
      from public.stall_media
      where stall_media.storage_path = name
        and stall_media.owner_id = (select auth.uid())
    )
  );

drop policy if exists commercial_stall_media_read_visible on storage.objects;
create policy commercial_stall_media_read_visible
  on storage.objects
  for select
  to anon, authenticated
  using (
    bucket_id = 'commercial-stall-media'
    and exists (
      select 1
      from public.stall_media
      join public.stalls on stalls.id = stall_media.stall_id
      where stall_media.storage_path = name
        and (
          stall_media.owner_id = (select auth.uid())
          or (
            stalls.review_status = 'approved'
            and private.is_active_subscription(stalls.owner_id)
          )
        )
    )
  );

drop policy if exists commercial_stall_media_delete_owner on storage.objects;
create policy commercial_stall_media_delete_owner
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'commercial-stall-media'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
