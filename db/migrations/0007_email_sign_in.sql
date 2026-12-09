-- One-time sign-in links by email (15 minutes, once). Same table as the codes: only the SHA-256
-- of the 32 random bytes is kept, and only the login role can read or write it.
alter table sign_in_code drop constraint if exists sign_in_code_made_by_check;
alter table sign_in_code add constraint sign_in_code_made_by_check check (made_by in ('coach', 'device', 'email'));
alter table sign_in_code add constraint sign_in_code_email_short check (made_by <> 'email' or expires_at <= created_at + interval '15 minutes');

-- When Rhys's invite went out by email (null = Rhys sent the link another way).
alter table client_invite add column if not exists emailed_at timestamptz;
