# RDH Coaching app

The coaching app for RDH Coaching. Docs are in [`docs/`](docs/README.md), and running it for real
clients is covered in [`deploy/homelab/README.md`](deploy/homelab/README.md).

## Run it on your computer

You need [Node.js 22](https://nodejs.org) (the LTS download), [Git](https://git-scm.com), and for
the live version [Docker Desktop](https://www.docker.com/products/docker-desktop/).

```sh
git clone https://github.com/rhyshume1997-alt/rdhcoachingapp.git
cd rdhcoachingapp
git checkout claude/rdh-coaching-platform-uiadpp
npm install
```

Optional: with the website repo cloned next to this one, `scripts/sync-brand-fonts.sh` adds the
Supreme font. Without it you get a system font.

### The demo: every feature, made-up clients, nothing saved anywhere

```sh
npm run dev
```

Open http://localhost:3000. The client app is at `/client` and the coach side at `/coach`.
Everything works with synthetic data kept in your browser. It's the place to see all the features,
including the ones that aren't live yet (bookings, roadmaps, meal plans, payments).

### The live app: real sign-in and a real database, on your machine only

```sh
docker compose -f deploy/local/docker-compose.yml up -d   # the database (leave Docker running)
npm run dev:live
```

Open http://localhost:3200/setup, use the setup token `local-setup-token`, then:

1. Make your coach account and scan the QR code with your authenticator app.
2. Add a client with any made-up name and email, write a programme and make an invite link.
3. Open the invite link in a private window, or on your phone (see below), and you're the client.
   Log a workout, send a check-in, then reply to it as Rhys.

Both can run at once: the demo on 3000, live on 3200. Edits to the code show up straight away
in both.

Your phone on the same Wi-Fi: find your computer's local IP (e.g. `192.168.1.20`) and run
`APP_URL=http://192.168.1.20:3200 npm run dev:live`, then open that address on your phone, and use
the same address on your computer too (sign-in checks the address matches). On Windows PowerShell:
`$env:APP_URL="http://192.168.1.20:3200"; npm run dev:live`. Installing to the home screen needs
https, so that only works on the homelab.

Start again from an empty database:

```sh
docker compose -f deploy/local/docker-compose.yml down -v
docker compose -f deploy/local/docker-compose.yml up -d
```

Only made-up people go in the local database. Real clients go on the homelab.

### Checks

```sh
npm test               # unit tests
npx tsc --noEmit       # types
npm run e2e            # browser tests for the demo
```
