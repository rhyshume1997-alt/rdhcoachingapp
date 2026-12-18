-- Retain saved accents and allow exactly three hex colours, never CSS.
alter table user_pref drop constraint if exists user_pref_accent_check;
alter table user_pref add constraint user_pref_accent_check check (
  accent in ('blue', 'teal', 'sea', 'slate', 'rose')
  or accent ~ '^p-[0-9A-F]{6}-[0-9A-F]{6}-[0-9A-F]{6}$'
);

-- Royal Purple & Platinum for new accounts. Existing choices stay intact.
alter table user_pref alter column accent set default 'p-080B11-D2D9E5-5020AB';
