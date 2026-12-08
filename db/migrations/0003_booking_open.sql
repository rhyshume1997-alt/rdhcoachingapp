-- Which session types a client can book. Clients can't read session_type_tier (it would show which
-- tiers exist), so this answers yes or no for one type: no tier rows means everyone, else their tier.
create or replace function session_type_open_to_me(type_id uuid) returns boolean language sql stable
  security definer set search_path = public as $$
  select not exists (select 1 from session_type_tier x where x.session_type_id = type_id)
      or exists (select 1 from session_type_tier x, my_client() c where x.session_type_id = type_id and x.tier_id = c.tier_id)
$$;
