create or replace function private.can_upload_rental_property_media(p_storage_path text)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select auth.uid() is not null
    and exists (
      select 1
      from public.rental_property_media m
      join public.rental_properties p on p.id = m.property_id
      where m.storage_path = p_storage_path
        and m.owner_id = auth.uid()
        and p.owner_id = auth.uid()
    );
$$;

revoke all on function private.can_upload_rental_property_media(text)
  from public, anon, authenticated;
grant execute on function private.can_upload_rental_property_media(text)
  to authenticated;

drop policy if exists rental_property_media_upload_own on storage.objects;
create policy rental_property_media_upload_own
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'rental-property-media'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and private.can_upload_rental_property_media(name)
  );

notify pgrst, 'reload schema';
