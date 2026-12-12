#!/bin/sh
# Puts Rhys's Stripe keys in deploy/homelab/.env without them showing on screen, in the shell's
# history or in the process list. Run it on the homelab, from anywhere:
#   sh deploy/homelab/set-stripe-keys.sh
# Press Enter at a prompt to keep what's there. Then restart the app: docker compose up -d app
set -eu
cd "$(dirname "$0")"
[ -f .env ] || { echo "No .env here yet. Copy .env.example to .env first (see README.md)."; exit 1; }

ask() {
  # $1 prompt, $2 pattern the key must match; prints the key (or nothing) on stdout only
  printf '%s' "$1" >&2
  stty -echo 2>/dev/null || true
  IFS= read -r v || v=""
  stty echo 2>/dev/null || true
  printf '\n' >&2
  if [ -n "$v" ] && ! printf '%s' "$v" | grep -Eq "$2"; then
    echo "That doesn't look right, so it wasn't saved." >&2
    v=""
  fi
  printf '%s' "$v"
}

trap 'stty echo 2>/dev/null || true' EXIT INT TERM
echo "Stripe keys for the RDH app. Nothing you paste is shown."
echo "Webhook signing secret: Stripe > Developers > Webhooks > the app's endpoint > Signing secret."
WH=$(ask "Signing secret (whsec_...), or Enter to keep: " '^whsec_[A-Za-z0-9]+$')
echo "API key: a restricted key with Customers: Read and Subscriptions: Write."
SK=$(ask "Restricted key (rk_live_... or rk_test_...), or Enter to keep: " '^(rk|sk)_(live|test)_[A-Za-z0-9]+$')

if [ -z "$WH" ] && [ -z "$SK" ]; then echo "Nothing changed."; exit 0; fi

umask 077
tmp=$(mktemp ./.env.XXXXXX)
# the values reach awk through the environment, never on its command line
NEW_WH="$WH" NEW_SK="$SK" awk '
  BEGIN { wh = ENVIRON["NEW_WH"]; sk = ENVIRON["NEW_SK"] }
  /^STRIPE_WEBHOOK_SECRET=/ { if (wh != "") { print "STRIPE_WEBHOOK_SECRET=" wh; seenwh = 1; next } }
  /^STRIPE_SECRET_KEY=/     { if (sk != "") { print "STRIPE_SECRET_KEY=" sk; seensk = 1; next } }
  { print }
  END {
    if (wh != "" && !seenwh) print "STRIPE_WEBHOOK_SECRET=" wh
    if (sk != "" && !seensk) print "STRIPE_SECRET_KEY=" sk
  }' .env > "$tmp"
chmod 600 "$tmp"
mv "$tmp" .env
unset WH SK
echo "Saved to .env. Now restart the app: docker compose up -d app"
