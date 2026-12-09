-- A client's swap must stay in the same food group as the item Rhys planned (the API works out the
-- grams; this makes sure no other path can swap chicken for chocolate).
create or replace function meal_swap_same_group(mid uuid, pos int, fid uuid) returns boolean language sql stable
  security definer set search_path = public as $$
  select exists (select 1 from meal_item i join food a on a.id = i.food_id, food b
                 where i.meal_id = mid and i.position = pos and b.id = fid and a.food_group = b.food_group)
$$;
drop policy ms_client on meal_swap;
create policy ms_client on meal_swap using (app_role() = 'client' and can_access_client(client_id))
  with check (app_role() = 'client' and can_access_client(client_id) and client_sees_meal(meal_id)
              and exists (select 1 from meal m where m.id = meal_id and m.client_id = meal_swap.client_id)
              and meal_swap_same_group(meal_id, position, food_id));
-- When Rhys publishes a new version, swaps on meals that haven't changed are carried over (same group only).
create policy ms_coach_carry on meal_swap for insert
  with check (app_role() = 'coach' and can_access_client(client_id) and meal_swap_same_group(meal_id, position, food_id));
create policy ms_coach_clear on meal_swap for delete using (app_role() = 'coach' and can_access_client(client_id));
