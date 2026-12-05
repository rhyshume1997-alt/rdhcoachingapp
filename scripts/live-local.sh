#!/usr/bin/env bash
# Run the built app in live mode on this machine against a local Postgres, for testing.
# Usage: DATABASE_URL=postgresql://... SETUP_TOKEN=... PORT=3200 scripts/live-local.sh
set -euo pipefail
cd "$(dirname "$0")/.."
[ -f .next/standalone/server.js ] || { echo "Run npm run build first"; exit 1; }
rm -rf .next/standalone/.next/static .next/standalone/public
cp -r .next/static .next/standalone/.next/static
cp -r public .next/standalone/public
node scripts/migrate.mjs
export RDH_MODE=live HOSTNAME=${HOSTNAME_BIND:-127.0.0.1} PORT=${PORT:-3200}
export APP_URL=${APP_URL:-http://localhost:$PORT} MEDIA_DIR=${MEDIA_DIR:-/tmp/rdh-media}
mkdir -p "$MEDIA_DIR"
exec node .next/standalone/server.js
