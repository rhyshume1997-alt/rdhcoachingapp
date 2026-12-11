-- What Rhys attached to a check-in reply: their numbers, charts and a photo pair, frozen as they
-- were when he sent it. The server builds it from the logs; nothing in it comes from the browser.
-- It sits on the check-in row, so the client reads only their own (the checkin policies) and Rhys
-- only his clients'. Photos are media ids: the photo route still checks media's own policies.
alter table checkin add column if not exists reply_extras jsonb
  check (reply_extras is null or (jsonb_typeof(reply_extras) = 'object' and pg_column_size(reply_extras) <= 65536));

-- Clients can't write it; Rhys can only reply.
create or replace function checkin_guard() returns trigger language plpgsql as $$
begin
  if app_role() = 'client' then
    if tg_op = 'UPDATE' and old.status = 'submitted' then raise exception 'check-in already sent'; end if;
    new.coach_reply := case when tg_op = 'UPDATE' then old.coach_reply else null end;
    new.reviewed_at := case when tg_op = 'UPDATE' then old.reviewed_at else null end;
    new.reply_extras := case when tg_op = 'UPDATE' then old.reply_extras else null end;
  elsif app_role() = 'coach' then
    if new.answers is distinct from old.answers or new.status is distinct from old.status or new.submitted_at is distinct from old.submitted_at
       or new.client_id is distinct from old.client_id or new.template_version_id is distinct from old.template_version_id or new.due_on is distinct from old.due_on then
      raise exception 'Rhys can only reply to a check-in';
    end if;
  end if;
  return new;
end $$;
