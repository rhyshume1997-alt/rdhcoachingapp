# Running RDH Coaching on the homelab

This runs the live app (real accounts, real Postgres with row-level security, photos on disk) on
one always-on machine at home. Clients reach it at an https address through a Cloudflare Tunnel,
which dials out from the homelab, so no ports are opened on the router.

What runs, all in Docker:

| Container | What it does |
| --- | --- |
| `app` | The Next.js server. Runs the database migrations on every start, then serves. |
| `db` | Postgres 16. Only the app and the backup container can reach it. |
| `backup` | A Postgres dump plus the photos every night, encrypted, 30 days kept. |
| `tunnel` | `cloudflared`, which carries https traffic from Cloudflare to the app. |

Cost: nothing, if you already have a domain on Cloudflare (the free plan is enough). If you don't,
see "No domain yet" at the bottom.

Tested: the database setup script, migrations as the app's own restricted login, the full live
end-to-end suite against that database, a load test (120 phones syncing at once, no errors, no
lost sets), and a backup that was decrypted and restored with every row, policy and grant intact.

---

## 1. The machine

- Any 64-bit Linux box that stays on: a mini PC, an old laptop or a NAS that runs Docker. 2 GB of
  RAM and 20 GB of disk is plenty to start. Wired network if you can.
- Docker Engine with the compose plugin (`docker compose version` should work).
- Turn on automatic security updates for the OS.
- Encrypt the disk if you can (LUKS on Linux). Photos and check-ins are health data.

## 2. Get the code

```sh
git clone https://github.com/rhyshume1997-alt/rdhcoachingapp.git
cd rdhcoachingapp
git checkout claude/rdh-coaching-platform-uiadpp   # until this is merged
```

Fonts: Supreme isn't in the repo (licence). With the website repo cloned next to this one, run
`scripts/sync-brand-fonts.sh`. Skip it and the app falls back to system fonts. Nothing breaks.

## 3. A backup key (on your laptop, not the homelab)

Backups are encrypted to a public key. The private key stays off the homelab, so a stolen box or
a leaked backup can't be read.

```sh
# macOS: brew install age      Windows: winget install FiloSottile.age
age-keygen -o rdh-backup.key
```

It prints `Public key: age1...`. That goes in `.env`. Put `rdh-backup.key` in your password
manager **and** on a USB stick in a drawer. Lose it and the backups are useless.

## 4. The tunnel

In the Cloudflare dashboard:

1. Zero Trust → Networks → Tunnels → **Create a tunnel** → Cloudflared. Call it `rdh`.
2. Copy the token from the install command (the long string after `--token`). Don't run the
   command. Docker runs cloudflared for you.
3. **Public hostname**: subdomain `app`, your domain, service type `HTTP`, URL `app:3000`.

The app's address is then `https://app.yourdomain.co.uk`.

Optional, recommended: Zero Trust → Access → Applications → add `app.yourdomain.co.uk/rhys` with a
policy that only allows your email (free for up to 50 people). Your coach screens then need a
Cloudflare email code as well as your password and authenticator. Clients aren't affected.

## 5. Settings

```sh
cd deploy/homelab
cp .env.example .env
chmod 600 .env
```

Fill in `.env`:

- `APP_URL`: the exact https address from step 4, with no trailing slash. Invite links, cookies
  and the cross-site checks all use it.
- `POSTGRES_PASSWORD`, `APP_DB_PASSWORD`: run `openssl rand -hex 24` once for each.
- `SETUP_TOKEN`: `openssl rand -hex 16`. You type it once at `/setup`.
- `TUNNEL_TOKEN`: from step 4.
- `BACKUP_AGE_RECIPIENT`: the `age1...` public key from step 3.

## 6. Start it

```sh
docker compose up -d --build
docker compose ps            # all four should be "running" (app shows "healthy" after ~30s)
docker compose logs app      # "applying 0001_schema ... database is up to date", then "Ready"
docker compose logs backup   # "backup ok: rdh-....tar.age" (one runs on start)
```

Then open `https://app.yourdomain.co.uk/setup` on your phone or laptop:

1. Enter the setup token, your name, email and a password (12+ characters).
2. Scan the QR code with an authenticator app (1Password, Google Authenticator, Authy) and enter
   the 6-digit code. Save the key shown under "Can't scan?" somewhere safe too: it's how you get
   back in if you lose your phone.
3. That's your coach account. `/setup` closes for good once it exists.

You sign in at `/signin` with email, password and the authenticator code.

## 7. First client

1. **Clients**, then **Add client**: name and email.
2. Write their programme (**Programme**), set targets, then **Make invite link**.
3. Send the link yourself: there's a WhatsApp button, or copy it into an email. The app doesn't
   send email yet.
4. The link works once and lasts 7 days. They tap **Join** and are in, with no password. Their
   phone stays signed in for 180 days.
5. New phone? On their old phone, **Account → Get a sign-in code** (10 minutes). Lost the old
   phone? Make a sign-in code from their page (24 hours, works once).

## 8. Backups: get them off the box

Encrypted backups land in `deploy/homelab/backups/`. A backup on the same disk as the data isn't
a backup, so copy them somewhere else every day. They're encrypted, so any storage will do.
Examples:

```sh
# to a USB drive mounted at /mnt/usb, nightly at 04:00 (crontab -e)
0 4 * * * rsync -a --delete /path/to/rdhcoachingapp/deploy/homelab/backups/ /mnt/usb/rdh-backups/

# or to Google Drive / OneDrive / Backblaze with rclone (rclone config first)
0 4 * * * rclone sync /path/to/rdhcoachingapp/deploy/homelab/backups remote:rdh-backups
```

**Test a restore once a month** on your laptop (it takes five minutes):

```sh
age -d -i rdh-backup.key rdh-YYYYMMDDTHHMMSSZ.tar.age | tar -xf -   # gives rdh.dump and media.tar
pg_restore -l rdh.dump | head                                        # lists tables: it's readable
```

## 9. Restoring for real

On a fresh machine (or after wiping `data/`), with the same `.env`:

```sh
docker compose up -d db                      # makes an empty database and the app's login
age -d -i rdh-backup.key rdh-....tar.age | tar -xf -
docker compose cp rdh.dump db:/tmp/rdh.dump
docker compose exec db pg_restore -U postgres -d rdh --no-owner --role=rdh_app --exit-on-error /tmp/rdh.dump
mkdir -p data && tar -C data -xf media.tar   # puts photos back in data/media
docker compose up -d                         # the app sees the database is up to date and starts
```

Everyone stays signed in, because sessions are in the database.

## 10. Updating

```sh
git pull
cd deploy/homelab && docker compose up -d --build
```

New migrations apply on start. They're checksummed and locked, so a restart mid-way is safe.
Check `docker compose logs app` afterwards.

## 11. When something's wrong

| Symptom | Look at |
| --- | --- |
| The site doesn't load | `docker compose logs tunnel`. Is the token right? In Cloudflare, is the hostname's service `http://app:3000`? |
| "bad origin" errors or sign-in won't stick | `APP_URL` must match the address in the browser exactly, https included. |
| App keeps restarting | `docker compose logs app`. Usually a wrong `APP_DB_PASSWORD`. It must be the same as on first start, because the database keeps the first one. |
| Backups stopped | `docker compose logs backup` and free disk space (`df -h`). |
| Disk filling up | Photos are in `data/media`, backups in `backups/` (30 days). |

Health check: `curl -s localhost:3000/api/health` on the homelab should say `{"ok":true,"mode":"live"}`.
A free uptime checker (UptimeRobot, Better Stack) pointed at `https://app.yourdomain.co.uk/api/health`
will text you if it goes down.

## What's live and what isn't yet

Live with real data: your sign-in (password + authenticator), client invites and sign-in codes,
clients, programmes with versions, targets, workouts logged offline and synced, swaps, check-ins
with photos (stripped on the phone), your replies, habits, food totals, progress, your check-in
and habit setup, the exercise library, From Rhys (announcements, PDFs and wins, under
Updates and on each client's page), roadmaps (Roadmap on each client's page; clients find
theirs under Progress), bookings (Bookings in the rail; clients book from Today), and goals
and cardio (Goals & cardio in the rail; clients log cardio from Train and find goals under Progress),
the library (Library in the rail; clients open it from Today), and meal plans (Meal plan on each
client's page; clients find theirs under Food).

Reminders are live too (Reminders in the rail; clients open theirs from the bell on Today).

Payments are live too (**Set up → Payments**; clients find theirs under More). See "Payments
(Stripe)" below.

Still demo-only (it lives at `/client` and `/coach` in demo mode, not in the live app): referrals.

PDFs are stored under `MEDIA_DIR/pdf`, so the media backup covers them.

Bookings don't send emails or reminders yet: clients see them in the app, and so do you.

Passkeys: a client can set up Face ID or fingerprint under Your account, then sign in with it on
that phone. They're tied to the host in `APP_URL`, so if you ever change the domain, clients add them
again (a code or email link still works). Your own sign-in stays password + authenticator.

## Reminders and notifications

You set the reminders under **Reminders** in the rail: what goes, when, and the words. The cron
container calls the app every 2 minutes and sends whatever's due. The rules always apply: at most
two a day, nothing in a client's quiet hours, nothing for paused clients, training reminders only on
the days they say they train and never more than you've planned for the week.

`CRON_SECRET` must be set in `.env` (`openssl rand -hex 24`), or `docker compose up` stops and says so.

For notifications on phones, make a key pair once on any machine with Node:

```
npx web-push generate-vapid-keys
```

and put them in `.env`:

```
VAPID_PUBLIC_KEY=B...
VAPID_PRIVATE_KEY=...
VAPID_SUBJECT=mailto:you@yourdomain.co.uk
```

Then `docker compose up -d`. Clients turn them on from Reminders in the app. On iPhone they have to
add the app to the home screen first (iOS 16.4 or later); the app tells them how. Keep the same keys:
new keys mean everyone has to turn notifications on again.

Without the keys, reminders still show in each client's list in the app, and go by email (if email's
set up) for the ones where you've ticked "Email it if they haven't turned on notifications".
Notifications go through Apple's, Google's or Mozilla's push service, encrypted so they can't read
them, and the words never carry weights, food or check-in answers.

## Email (optional)

With `RESEND_API_KEY` and `EMAIL_FROM` in `.env`, two things change:

- A client's page gets an **Email the invite** button. The link still shows underneath, so you
  can WhatsApp it as well.
- The sign-in page offers **Email me a link** to clients who've already joined. The link works
  once, for 15 minutes. Anyone can type any address and gets the same answer, so it doesn't give
  away who you coach.

To set it up: in Resend, verify the domain you'll send from (it adds a few DNS records), make an
API key with sending access, and put both in `.env`:

```
RESEND_API_KEY=re_...
EMAIL_FROM=Rhys at RDH Coaching <app@yourdomain.co.uk>
EMAIL_REPLY_TO=you@yourdomain.co.uk   # optional
```

Then `docker compose up -d` to restart the app. Emails never include weights, check-ins, food or
photos. Without the key, nothing is sent and everything else works as before.

## Payments (Stripe)

Money, cards and bank details stay in Stripe. The app shows each client their own price, their
Stripe payment link and your customer portal link, and lets them give notice in one tap. Clients
who pay by bank transfer or cash see their price with no Pay button and no portal link. Notice is
always a month: coaching ends at the end of the first paid month that's at least a month from the
day they give it. The app keeps no card or bank numbers.

What you do in Stripe (in test mode first, then again in live mode):

1. **A payment link per client.** Products → add a product with their monthly price → Payment
   links → Create. Paste it on **Set up → Payments**, on their row, with the monthly price (or on
   their own page under Payments). For anyone paying by bank transfer or cash, tick **Pays another
   way** instead and leave the link empty.
   The app adds the client's id to the link, and clients are told to pay with the email they sign
   in with, so their payment matches them.
2. **The customer portal.** Settings → Billing → Customer portal. Let customers update payment
   methods and see invoices. **Turn off "Cancel subscriptions"**, so notice always comes through the
   app and you hear about it. Copy the portal's login link (`https://billing.stripe.com/p/login/…`)
   into **Set up → Payments → Customer portal**.

That's enough to take payments. Without the next part, the app doesn't know anyone's billing date,
so notice ends one calendar month after the day it's given, and you cancel the subscription in
Stripe yourself for that date (the app says so on Today and on Payments).

**Optional: connect Stripe to the app**, so notice ends on a billing date and Stripe stops on its own:

1. Developers → Webhooks → Add endpoint: `https://app.yourdomain.co.uk/api/stripe/webhook`. Events:
   `customer.created`, `customer.updated`, `checkout.session.completed`,
   `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`,
   `invoice.paid`, `invoice.payment_failed`, `charge.refunded`. Copy its **Signing secret** (`whsec_…`).
2. Developers → API keys → **Create restricted key**, with Customers: Read and Subscriptions: Write
   and nothing else. Copy it (`rk_live_…`).
3. On the homelab, paste both in. Nothing you paste is shown, and nothing goes in the shell history:

   ```sh
   sh deploy/homelab/set-stripe-keys.sh
   cd deploy/homelab && docker compose up -d app
   ```

Then Stripe sends the app each customer, subscription and invoice, matched to clients by email.
When someone gives notice, the app sets their subscription to stop on the end date (and clears it
if they withdraw). On **Set up → Payments**, each notice says whether Stripe is set to stop. If it
says it isn't, check that subscription in Stripe. Never put the keys anywhere else, and if one
leaks, roll it in Stripe and run the script again.

## No domain yet

A Cloudflare Tunnel with your own address needs a domain whose DNS is on Cloudflare. Domains cost
roughly £8–£12 a year. If the website's domain already sits on Cloudflare, use a subdomain of it.
Don't move a domain's DNS to Cloudflare without checking the website and email keep working.

A free stopgap with no domain is **Tailscale Funnel**: install Tailscale on the homelab, then
`tailscale funnel --bg 3000`. That gives `https://<machine>.<tailnet>.ts.net`. Use that as
`APP_URL`, and remove the `tunnel` service from `docker-compose.yml`.
