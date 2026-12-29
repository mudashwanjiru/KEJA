grant update (status) on table public.stalls to authenticated;

drop policy if exists stalls_owner_update_availability on public.stalls;
create policy stalls_owner_update_availability
  on public.stalls
  for update
  to authenticated
  using (
    owner_id = (select auth.uid())
    and review_status = 'approved'
    and status in ('vacant', 'occupied')
  )
  with check (
    owner_id = (select auth.uid())
    and review_status = 'approved'
    and status in ('vacant', 'occupied')
  );

drop policy if exists stalls_reviewer_update_guard on public.stalls;
create policy stalls_reviewer_update_guard
  on public.stalls
  as restrictive
  for update
  to authenticated
  using (
    (
      review_status in ('pending', 'approved')
      and private.current_user_is_stall_reviewer()
    )
    or (
      owner_id = (select auth.uid())
      and review_status = 'approved'
      and status in ('vacant', 'occupied')
    )
  )
  with check (
    (
      review_status in ('approved', 'rejected')
      and private.current_user_is_stall_reviewer()
    )
    or (
      owner_id = (select auth.uid())
      and review_status = 'approved'
      and status in ('vacant', 'occupied')
    )
  );

notify pgrst, 'reload schema';
