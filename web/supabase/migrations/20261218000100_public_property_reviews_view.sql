create or replace view public.public_rental_property_reviews
with (security_barrier = true)
as
select id, property_id, rating, body, created_at
from public.rental_property_reviews
where status = 'approved';

grant select on public.public_rental_property_reviews to anon, authenticated;
