-- Passkeys (Face ID, fingerprint, phone screen lock) for clients. Only the public key is kept.
-- Like the other sign-in tables, only the login role reads or writes these.
create table if not exists passkey (
  id            text primary key check (length(id) between 16 and 1400),  -- credential ID, base64url
  user_id       uuid not null references app_user(id) on delete cascade,
  public_key    bytea not null,
  counter       bigint not null default 0,
  transports    text[] not null default '{}',
  device_type   text not null check (device_type in ('singleDevice', 'multiDevice')),
  backed_up     boolean not null default false,
  label         text not null default '' check (length(label) <= 60),
  created_at    timestamptz not null default now(),
  last_used_at  timestamptz
);
create index if not exists passkey_user on passkey (user_id);

-- One challenge per ceremony: only its SHA-256 is kept, it works once and lasts 5 minutes.
create table if not exists webauthn_challenge (
  challenge_hash bytea primary key check (length(challenge_hash) = 32),
  purpose        text not null check (purpose in ('register', 'signin')),
  user_id        uuid references app_user(id) on delete cascade,
  expires_at     timestamptz not null,
  check ((purpose = 'register') = (user_id is not null))
);

revoke all on passkey, webauthn_challenge from app_rw;
alter table passkey enable row level security;             alter table passkey force row level security;
alter table webauthn_challenge enable row level security;  alter table webauthn_challenge force row level security;
-- no policies: only the login role (which bypasses RLS) reads or writes these
