-- Rhys's own exercise clips: short phone videos, re-encoded on the server to a small silent MP4
-- with no metadata (no location), stored under MEDIA_DIR like photos. A clip belongs to Rhys,
-- not to a client, so it gets its own policies; the photo policies above never see these rows.

alter table media add column coach_id uuid references coach(user_id);
alter table media add constraint media_clip_owner check (
  (kind = 'exercise_demo') = (coach_id is not null)
  and (kind <> 'exercise_demo' or owner_client_id is null));

alter table exercise add constraint exercise_demo_media_fk foreign key (demo_media_id) references media(id);

-- Rhys: his own clips only.
create policy media_coach_clip on media
  using (app_role() = 'coach' and kind = 'exercise_demo' and coach_id = app_user_id())
  with check (app_role() = 'coach' and kind = 'exercise_demo' and coach_id = app_user_id());

-- Clients: read their own coach's clips. They can't write any.
create policy media_client_clip on media for select
  using (app_role() = 'client' and kind = 'exercise_demo' and coach_id = (select c.coach_id from my_client() c));
