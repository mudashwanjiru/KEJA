create or replace function public.get_public_listing_promotion_ranks(
  p_listing_type text,
  p_listing_ids uuid[]
)
returns table (listing_id uuid, tier_rank integer)
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
begin
  if p_listing_type is null or p_listing_type not in ('property', 'stall') then
    raise exception 'Choose a valid listing type';
  end if;

  if p_listing_ids is null or cardinality(p_listing_ids) = 0 then
    return;
  end if;
  if cardinality(p_listing_ids) > 500 then
    raise exception 'Too many listings to rank at once';
  end if;

  if p_listing_type = 'property' then
    return query
    select p.id,
      case s.plan
        when 'starter' then 1
        when 'pro' then 2
        when 'premier' then 3
      end
    from public.rental_properties p
    join public.subscriptions s on s.user_id = p.owner_id
    where p.id = any(p_listing_ids)
      and p.verification_status = 'verified'
      and p.listing_status in ('available', 'available_soon', 'occupied')
      and s.active_until > now();
  else
    return query
    select s_listing.id,
      case subscription.plan
        when 'starter' then 1
        when 'pro' then 2
        when 'premier' then 3
      end
    from public.stalls s_listing
    join public.subscriptions subscription on subscription.user_id = s_listing.owner_id
    where s_listing.id = any(p_listing_ids)
      and s_listing.review_status = 'approved'
      and subscription.active_until > now();
  end if;
end;
$$;

revoke all on function public.get_public_listing_promotion_ranks(text, uuid[])
  from public, anon, authenticated;
grant execute on function public.get_public_listing_promotion_ranks(text, uuid[])
  to anon, authenticated;

notify pgrst, 'reload schema';
