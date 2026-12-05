#!/bin/sh
# Nightly: a Postgres dump and the photos, encrypted to an age public key, kept for N days.
# The private key never lives on the homelab, so a stolen disk or backup can't be read.
set -eu
command -v age >/dev/null || { echo "age is missing from this image"; exit 1; }
case "${BACKUP_AGE_RECIPIENT:-}" in age1*) ;; *) echo "BACKUP_AGE_RECIPIENT must be an age public key (age1...)"; exit 1;; esac
mkdir -p /backups
run() {
  ts=$(date -u +%Y%m%dT%H%M%SZ)
  tmp=$(mktemp -d)
  pg_dump --format=custom --file="$tmp/rdh.dump"
  tar -C / -cf "$tmp/media.tar" media
  tar -C "$tmp" -cf - rdh.dump media.tar | age -r "$BACKUP_AGE_RECIPIENT" -o "/backups/rdh-$ts.tar.age"
  rm -rf "$tmp"
  find /backups -name 'rdh-*.tar.age' -mtime +"$BACKUP_KEEP_DAYS" -delete
  echo "backup ok: rdh-$ts.tar.age ($(du -h "/backups/rdh-$ts.tar.age" | cut -f1))"
}
run   # one on start, so you know it works
while true; do
  now=$(date -u +%s)
  next=$(date -u -d "$(date -u +%Y-%m-%d) $(printf %02d "$BACKUP_HOUR"):00:00" +%s 2>/dev/null || echo $((now + 86400)))
  [ "$next" -le "$now" ] && next=$((next + 86400))
  sleep $((next - now))
  run || echo "backup FAILED at $(date -u)"
done
