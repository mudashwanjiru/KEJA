revoke delete on table public.stalls from public, anon, authenticated;
grant delete on table public.stalls to authenticated;

drop policy if exists stalls_owner_delete on public.stalls;
create policy stalls_owner_delete
  on public.stalls
  for delete
  to authenticated
  using (owner_id = (select auth.uid()));

notify pgrst, 'reload schema';
