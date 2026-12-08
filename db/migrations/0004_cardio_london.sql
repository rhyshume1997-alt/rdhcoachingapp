-- Clients log cardio by their own calendar day. The window was in the database's time zone, which
-- refused "today" just after midnight in summer. It's London's day now, like everything else.
drop policy ce_client on cardio_entry;
create policy ce_client on cardio_entry using (app_role() = 'client' and can_access_client(client_id))
  with check (app_role() = 'client' and can_access_client(client_id)
              and day between (now() at time zone 'Europe/London')::date - 7 and (now() at time zone 'Europe/London')::date);
