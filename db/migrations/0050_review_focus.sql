-- Private coach notes. A check-in owns one editable focus for the following review.
create table review_focus (
  checkin_id uuid primary key references checkin(id) on delete cascade,
  note text not null check (length(note) between 1 and 500),
  measure text not null check (measure in ('sessions','food','manual')),
  target int check (target between 1 and 7),
  check ((measure='manual') = (target is null))
);
alter table review_focus enable row level security;
alter table review_focus force row level security;
grant select,insert,update,delete on review_focus to app_rw;
create policy focus_owner on review_focus using (
  app_role()='coach' and exists(select 1 from checkin k join client cl on cl.id=k.client_id
    where k.id=checkin_id and k.status='submitted' and cl.coach_id=app_user_id())
);
