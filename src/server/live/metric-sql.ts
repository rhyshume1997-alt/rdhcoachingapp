/** Use the published unit and label on the day of entry. A dedicated measurement
 * takes priority. Ambiguous duplicate habit readings are left out. */
export const habitReadings = `
 left join lateral (
   select
     case when count(*) filter(where metric='weight')=1 then max(value) filter(where metric='weight') end weight,
     case when count(*) filter(where metric='steps')=1 then max(value) filter(where metric='steps') end steps,
     case when count(*) filter(where metric='sleep')=1 then max(value) filter(where metric='sleep') end sleep,
     case when count(*) filter(where metric='waist')=1 then max(value) filter(where metric='waist') end waist
   from (
    select h.value::float8 as value,case
      when lower(item->>'unit')='kg' and lower(item->>'label') in ('weigh in','weigh-in','bodyweight','body weight','weight') then 'weight'
      when lower(item->>'unit')='steps' then 'steps'
      when lower(item->>'unit') in ('h','hrs','hours') and lower(item->>'label') like '%sleep%' then 'sleep'
      when lower(item->>'unit')='cm' and lower(item->>'label') like '%waist%' then 'waist'
    end as metric
    from habit_log h join habit_plan_version v on v.id=h.plan_version_id
    cross join lateral jsonb_array_elements(v.body) item
    where h.client_id=$1 and h.day=d and h.value is not null and item->>'id'=h.habit_key
   ) matched
 ) hm on true`;
