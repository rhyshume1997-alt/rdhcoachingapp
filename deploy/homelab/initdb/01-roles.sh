#!/bin/sh
# First start only (empty data dir). Makes the app's own login, which owns the database and runs
# the migrations, and the app_rw role every request runs as (RLS applies to it).
set -eu
psql -v ON_ERROR_STOP=1 -v pw="$APP_DB_PASSWORD" --username postgres <<'SQL'
create role rdh_app login bypassrls password :'pw';
create role app_rw nologin;
grant app_rw to rdh_app with admin option;
create database rdh owner rdh_app;
SQL
psql -v ON_ERROR_STOP=1 --username postgres --dbname rdh <<'SQL'
revoke create on schema public from public;
alter schema public owner to rdh_app;
SQL
