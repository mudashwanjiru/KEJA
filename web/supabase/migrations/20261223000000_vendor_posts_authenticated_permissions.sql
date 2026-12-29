grant select (id, stall_id, body, status, likes_count, created_at)
  on public.vendor_posts to anon, authenticated;
grant insert (owner_id, stall_id, body, status)
  on public.vendor_posts to authenticated;
grant delete on public.vendor_posts to authenticated;
grant update (status) on public.vendor_posts to authenticated;

notify pgrst, 'reload schema';
