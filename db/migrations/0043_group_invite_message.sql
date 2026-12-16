-- Rhys's editable welcome message for the logins he sends to a group. Empty means "use the standing words".
alter table group_programme add column if not exists invite_message text not null default '' check (length(invite_message) <= 3000);
