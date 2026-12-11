import "server-only";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { all, asLogin, asUser, one, type Tx, type Who } from "./db";
import { checkTotp, codeHash, hashPassword, newCode, newToken, newTotpSecret, passwordProblem, sha256, tokenHash, uuid, verifyPassword } from "./crypto";
import { appUrl, secureCookies } from "./env";
import { emailConfigured, inviteEmail, sendEmail, signInEmail } from "./email";
import {
  generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse,
  type AuthenticationResponseJSON, type PublicKeyCredentialCreationOptionsJSON, type PublicKeyCredentialRequestOptionsJSON, type RegistrationResponseJSON,
} from "@simplewebauthn/server";

/**
 * Sign-in. Invite-only, one account per client, no client passwords.
 *
 * - Rhys: email + password + authenticator code. Set up once at /setup with SETUP_TOKEN.
 * - A client joins from their invite link (32 random bytes, 7 days, works once).
 * - After that, a client signs in on a new phone (or the installed app, which on iPhone has its
 *   own cookies) with an 8-character code: from Rhys (24 hours) or from a phone they're already
 *   signed in on (10 minutes). Codes work once.
 * - Sessions are a random cookie; only its SHA-256 is stored. HttpOnly, SameSite=Lax, Secure.
 */

const COOKIE = () => (secureCookies() ? "__Host-rdh_s" : "rdh_s");
const DAY = 86_400_000;
const LIFETIME = { coach: 14 * DAY, client: 180 * DAY } as const;

export interface Session extends Who {
  name: string;
  email: string;
  clientId: string | null;
  coachId: string;
  tokenHash: Buffer;
}

/* ------------------------------ request helpers ------------------------------ */

export async function clientIp(): Promise<string> {
  const h = await headers();
  return h.get("cf-connecting-ip") ?? h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? h.get("x-real-ip") ?? "unknown";
}
const bucket = (kind: string, v: string) => `${kind}:${sha256(v.toLowerCase()).toString("hex").slice(0, 32)}`;

/** Failed attempts in the window. Kept in Postgres so a restart doesn't reset them. */
async function tooMany(c: Tx, buckets: string[], max: number, minutes: number): Promise<boolean> {
  const r = await one<{ n: number }>(c, "select count(*)::int n from auth_attempt where bucket = any($1) and at > now() - make_interval(mins => $2) group by bucket order by n desc limit 1", [buckets, minutes]);
  return Number(r?.n ?? 0) >= max;
}
async function recordFail(c: Tx, buckets: string[]) {
  for (const b of buckets) await c.query("insert into auth_attempt (bucket) values ($1)", [b]);
  if (Math.random() < 0.05) await c.query("delete from auth_attempt where at < now() - interval '1 day'");
}

async function startSession(c: Tx, userId: string, role: "coach" | "client") {
  const token = newToken();
  const h = await headers();
  await c.query("insert into auth_session (token_hash, user_id, role, expires_at, user_agent) values ($1, $2, $3, now() + make_interval(secs => $4), $5)",
    [tokenHash(token), userId, role, LIFETIME[role] / 1000, (h.get("user-agent") ?? "").slice(0, 200)]);
  (await cookies()).set(COOKIE(), token, { httpOnly: true, secure: secureCookies(), sameSite: "lax", path: "/", maxAge: LIFETIME[role] / 1000 });
}

/* ------------------------------ reading the session ------------------------------ */

export const getSession = cache(async (): Promise<Session | null> => {
  const token = (await cookies()).get(COOKIE())?.value;
  if (!token || token.length > 100) return null;
  const th = tokenHash(token);
  return asLogin(async (c) => {
    const row = await one<{ user_id: string; role: "coach" | "client"; name: string; email: string; client_id: string | null; coach_id: string | null; stale: boolean; status: string | null }>(c, `
      select s.user_id, s.role, u.name, u.email, cl.id client_id, coalesce(cl.coach_id, co.user_id) coach_id,
             s.last_seen_at < now() - interval '1 hour' stale, cl.status::text status
        from auth_session s
        join app_user u on u.id = s.user_id and u.disabled_at is null
        left join client cl on cl.user_id = u.id
        left join coach co on co.user_id = u.id
       where s.token_hash = $1 and s.revoked_at is null and s.expires_at > now()`, [th]);
    if (!row || !row.coach_id) return null;
    if (row.role === "client" && (row.status === "archived" || !row.client_id)) return null;
    if (row.stale) {
      await c.query("update auth_session set last_seen_at = now(), expires_at = greatest(expires_at, now() + make_interval(secs => $2)) where token_hash = $1", [th, LIFETIME[row.role] / 1000]);
      if (row.client_id) await c.query("update client set last_seen_at = now() where id = $1", [row.client_id]);
    }
    return { userId: row.user_id, role: row.role, name: row.name, email: row.email, clientId: row.client_id, coachId: row.coach_id, tokenHash: th };
  });
});

export async function requireCoach(): Promise<Session> {
  const s = await getSession();
  if (!s || s.role !== "coach") redirect("/signin?as=rhys");
  return s;
}
export async function requireClient(): Promise<Session & { clientId: string }> {
  const s = await getSession();
  if (!s || s.role !== "client" || !s.clientId) redirect("/signin");
  return s as Session & { clientId: string };
}

export async function signOut() {
  const s = await getSession();
  if (s) await asLogin((c) => c.query("update auth_session set revoked_at = now() where token_hash = $1", [s.tokenHash]));
  (await cookies()).delete(COOKIE());
}

/* ------------------------------ Rhys ------------------------------ */

export type Result = { ok: true } | { ok: false; error: string };
const GENERIC = "That didn't work. Check the details and try again.";

export async function coachSignIn(email: string, password: string, code: string): Promise<Result> {
  const ip = await clientIp();
  const buckets = [bucket("ip", ip), bucket("email", email)];
  return asLogin(async (c) => {
    if (await tooMany(c, buckets, 8, 15)) return { ok: false, error: "Too many tries. Wait 15 minutes and try again." };
    const u = await one<{ id: string; hash: string; secret: Buffer; last_step: string }>(c, `
      select u.id, p.hash, t.secret, t.last_step::text last_step from app_user u
        join coach co on co.user_id = u.id
        join auth_password p on p.user_id = u.id
        join auth_totp t on t.user_id = u.id and t.confirmed_at is not null
       where u.email = $1 and u.role = 'coach' and u.disabled_at is null`, [email.trim()]);
    // always spend the scrypt time, so a wrong email takes as long as a wrong password
    const pwOk = await verifyPassword(password, u?.hash ?? "scrypt$32768$8$1$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=");
    const step = u && pwOk ? checkTotp(u.secret, code, Date.now(), Number(u.last_step)) : null;
    if (!u || !pwOk || step === null) { await recordFail(c, buckets); return { ok: false, error: GENERIC }; }
    await c.query("update auth_totp set last_step = $2 where user_id = $1", [u.id, step]);
    await startSession(c, u.id, "coach");
    return { ok: true };
  });
}

/** Is the app still waiting for Rhys's account? */
export async function needsSetup(): Promise<boolean> {
  return asLogin(async (c) => !(await one(c, "select 1 from coach co join auth_totp t on t.user_id = co.user_id and t.confirmed_at is not null limit 1")));
}

/**
 * First run, step 1: make Rhys's account and an authenticator secret. Allowed only while no coach
 * has finished setting up, and only with the SETUP_TOKEN from the server's environment.
 */
export async function setupStart(input: { token: string; name: string; email: string; password: string }): Promise<{ ok: true; secret: Buffer; email: string } | { ok: false; error: string }> {
  const want = process.env.SETUP_TOKEN ?? "";
  if (want.length < 16 || !timingEqual(input.token, want)) return { ok: false, error: "That setup token isn't right. It's SETUP_TOKEN in the server's .env." };
  const pwBad = passwordProblem(input.password);
  if (pwBad) return { ok: false, error: pwBad };
  const email = input.email.trim();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { ok: false, error: "That email doesn't look right." };
  if (!input.name.trim()) return { ok: false, error: "Add your name." };
  return asLogin(async (c) => {
    if (!(await needsSetupTx(c))) return { ok: false, error: "Setup's already done. Sign in instead." };
    // start again cleanly if an earlier attempt was left half-way
    const old = await one<{ id: string }>(c, "select u.id from app_user u join coach co on co.user_id = u.id limit 1");
    let id = old?.id ?? uuid();
    if (old) {
      await c.query("update app_user set name = $2, email = $3 where id = $1", [id, input.name.trim(), email]);
    } else {
      id = uuid();
      await c.query("insert into app_user (id, email, name, role, mfa_enabled) values ($1, $2, $3, 'coach', false)", [id, email, input.name.trim()]);
      await c.query("insert into coach (user_id) values ($1)", [id]);
    }
    await c.query("insert into auth_password (user_id, hash) values ($1, $2) on conflict (user_id) do update set hash = excluded.hash, updated_at = now()", [id, await hashPassword(input.password)]);
    const secret = newTotpSecret();
    await c.query("insert into auth_totp (user_id, secret) values ($1, $2) on conflict (user_id) do update set secret = excluded.secret, confirmed_at = null, last_step = 0", [id, secret]);
    return { ok: true, secret, email };
  });
}
async function needsSetupTx(c: Tx) {
  return !(await one(c, "select 1 from coach co join auth_totp t on t.user_id = co.user_id and t.confirmed_at is not null limit 1"));
}
/** First run, step 2: the first code from the authenticator app proves it's set up. Then seed and sign in. */
export async function setupFinish(token: string, code: string, seed: (c: Tx, coachId: string) => Promise<void>): Promise<Result> {
  const want = process.env.SETUP_TOKEN ?? "";
  if (want.length < 16 || !timingEqual(token, want)) return { ok: false, error: "That setup token isn't right." };
  return asLogin(async (c) => {
    if (!(await needsSetupTx(c))) return { ok: false, error: "Setup's already done. Sign in instead." };
    const t = await one<{ user_id: string; secret: Buffer }>(c, "select t.user_id, t.secret from auth_totp t join coach co on co.user_id = t.user_id limit 1");
    if (!t) return { ok: false, error: "Start again from the first step." };
    const step = checkTotp(t.secret, code, Date.now());
    if (step === null) return { ok: false, error: "That code didn't match. Use the newest one in the app." };
    await c.query("update auth_totp set confirmed_at = now(), last_step = $2 where user_id = $1", [t.user_id, step]);
    await c.query("update app_user set mfa_enabled = true, email_verified = true where id = $1", [t.user_id]);
    await seed(c, t.user_id);
    await startSession(c, t.user_id, "coach");
    return { ok: true };
  });
}

function timingEqual(a: string, b: string) {
  const x = sha256(a), y = sha256(b);
  return x.equals(y);
}

/* ------------------------------ clients: invites ------------------------------ */

/** A fresh invite link for a client who hasn't joined. Any earlier unused link stops working. */
export async function makeInvite(coach: Who, clientId: string): Promise<{ ok: true; token: string } | { ok: false; error: string }> {
  return asUser(coach, async (c) => {
    const cl = await one<{ email: string | null; user_id: string | null }>(c, "select email, user_id from client where id = $1", [clientId]);
    if (!cl) return { ok: false, error: "No such client." };
    if (cl.user_id) return { ok: false, error: "They've already joined. Give them a sign-in code instead." };
    if (!cl.email) return { ok: false, error: "Add their email first." };
    await c.query("update client_invite set revoked_at = now() where client_id = $1 and used_at is null and revoked_at is null", [clientId]);
    const raw = Buffer.from(newToken(), "base64url");
    await c.query("insert into client_invite (id, client_id, coach_id, email, token_hash, expires_at) values ($1, $2, $3, $4, $5, now() + interval '7 days')",
      [uuid(), clientId, coach.userId, cl.email, sha256(raw)]);
    return { ok: true, token: raw.toString("base64url") };
  });
}

/** What the invite page shows before they accept: their first name, or nothing for a bad link. */
export async function peekInvite(token: string): Promise<{ name: string } | null> {
  const raw = decodeToken(token);
  if (!raw) return null;
  return asLogin(async (c) => one<{ name: string }>(c, `
    select cl.preferred_name name from client_invite i join client cl on cl.id = i.client_id
     where i.token_hash = $1 and i.used_at is null and i.revoked_at is null and i.expires_at > now() and cl.user_id is null`, [sha256(raw)]));
}

export async function acceptInvite(token: string): Promise<Result> {
  const raw = decodeToken(token);
  const ip = await clientIp();
  return asLogin(async (c) => {
    if (await tooMany(c, [bucket("ip", ip)], 20, 15)) return { ok: false, error: "Too many tries. Wait 15 minutes." };
    const inv = raw ? await one<{ client_id: string; email: string; name: string }>(c, `
      select i.client_id, i.email, cl.preferred_name name from client_invite i join client cl on cl.id = i.client_id
       where i.token_hash = $1 and i.used_at is null and i.revoked_at is null and i.expires_at > now() and cl.user_id is null`, [sha256(raw)]) : null;
    if (!inv || !raw) { await recordFail(c, [bucket("ip", ip)]); return { ok: false, error: "This link has been used or has run out. Ask Rhys for a new one." }; }
    const taken = await one(c, "select 1 from app_user where email = $1", [inv.email]);
    if (taken) return { ok: false, error: "There's already an account with this email. Ask Rhys to sort it." };
    const userId = uuid();
    await c.query("insert into app_user (id, email, email_verified, name, role) values ($1, $2, true, $3, 'client')", [userId, inv.email, inv.name]);
    const linked = await one<{ accept_invite: string | null }>(c, "select accept_invite($1, $2)", [raw, userId]);
    if (!linked?.accept_invite) throw new Error("invite could not be linked");
    await c.query("update client set status = 'active', started_on = coalesce(started_on, current_date) where id = $1", [inv.client_id]);
    await startSession(c, userId, "client");
    return { ok: true };
  });
}

function decodeToken(t: string): Buffer | null {
  if (!/^[A-Za-z0-9_-]{43}$/.test(t)) return null;
  const b = Buffer.from(t, "base64url");
  return b.length === 32 ? b : null;
}

/** Make a fresh invite and email it to the client. The link is still returned for copy/WhatsApp. */
export async function emailInvite(coach: Who, clientId: string): Promise<{ ok: true; token: string; emailed: boolean; emailError?: string } | { ok: false; error: string }> {
  const r = await makeInvite(coach, clientId);
  if (!r.ok) return r;
  if (!emailConfigured()) return { ...r, emailed: false, emailError: "Email isn't set up on the server yet, so send the link yourself." };
  const raw = Buffer.from(r.token, "base64url");
  const cl = await asUser(coach, (c) => one<{ email: string; name: string }>(c, "select email, preferred_name name from client where id = $1", [clientId]));
  if (!cl) return { ...r, emailed: false, emailError: "No such client." };
  const sent = await sendEmail(inviteEmail(cl.name, `${appUrl()}/invite/${r.token}`, `invite:${sha256(raw).toString("hex").slice(0, 40)}`, cl.email));
  if (!sent.ok) return { ...r, emailed: false, emailError: sent.reason === "unreachable" ? "Couldn't reach the email service. Send the link yourself, or try again." : "The email didn't go. Send the link yourself." };
  await asUser(coach, (c) => c.query("update client_invite set emailed_at = now() where token_hash = $1", [sha256(raw)]));
  return { ...r, emailed: true };
}

/* ------------------------------ clients: sign-in codes ------------------------------ */

/** Rhys makes a code for a client who's joined (new phone, lost the app). 24 hours, once. */
export async function makeCodeForClient(coach: Who, clientId: string): Promise<{ ok: true; code: string } | { ok: false; error: string }> {
  const cl = await asUser(coach, (c) => one<{ user_id: string | null }>(c, "select user_id from client where id = $1", [clientId]));
  if (!cl) return { ok: false, error: "No such client." };
  if (!cl.user_id) return { ok: false, error: "They haven't joined yet. Send the invite link." };
  const code = newCode();
  await asLogin((c) => c.query("insert into sign_in_code (code_hash, user_id, made_by, expires_at) values ($1, $2, 'coach', now() + interval '24 hours')", [codeHash(code), cl.user_id]));
  return { ok: true, code };
}

/** A signed-in client adds another device (the installed app). 10 minutes, once. */
export async function makeDeviceCode(): Promise<{ ok: true; code: string } | { ok: false; error: string }> {
  const s = await getSession();
  if (!s || s.role !== "client") return { ok: false, error: "Sign in first." };
  const code = newCode();
  await asLogin(async (c) => {
    await c.query("delete from sign_in_code where user_id = $1 and made_by = 'device' and used_at is null", [s.userId]);
    await c.query("insert into sign_in_code (code_hash, user_id, made_by, expires_at) values ($1, $2, 'device', now() + interval '10 minutes')", [codeHash(code), s.userId]);
  });
  return { ok: true, code };
}

export async function redeemCode(code: string): Promise<Result> {
  const ip = await clientIp();
  const b = [bucket("ip", ip)];
  return asLogin(async (c) => {
    if (await tooMany(c, b, 10, 15)) return { ok: false, error: "Too many tries. Wait 15 minutes and try again." };
    const row = await one<{ user_id: string }>(c, `
      update sign_in_code set used_at = now()
       where code_hash = $1 and made_by <> 'email' and used_at is null and expires_at > now()
         and exists (select 1 from app_user u join client cl on cl.user_id = u.id where u.id = sign_in_code.user_id and u.disabled_at is null and cl.status <> 'archived')
      returning user_id`, [codeHash(code)]);
    if (!row) { await recordFail(c, b); return { ok: false, error: "That code didn't work. It may have been used or run out. Ask Rhys for a new one." }; }
    await startSession(c, row.user_id, "client");
    return { ok: true };
  });
}

/* ------------------------------ clients: email sign-in links ------------------------------ */

export const canEmailSignIn = () => emailConfigured();

/**
 * A client asks for a sign-in link. The answer is the same whether or not the email is on the
 * list, so nobody can use this to find out who Rhys coaches. 3 an hour per address, 10 per IP.
 */
export async function requestEmailLink(email: string): Promise<Result> {
  if (!emailConfigured()) return { ok: false, error: "Email sign-in isn't set up yet. Ask Rhys for a code." };
  const addr = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(addr) || addr.length > 200) return { ok: false, error: "That doesn't look like an email address." };
  const ip = await clientIp();
  const ipB = bucket("mail-ip", ip), emB = bucket("mail-em", addr);
  const made = await asLogin(async (c) => {
    if (await tooMany(c, [ipB], 10, 60) || await tooMany(c, [emB], 3, 60)) return "slow" as const;
    await recordFail(c, [ipB, emB]); // counts requests, not just failures
    const u = await one<{ id: string }>(c, `
      select u.id from app_user u join client cl on cl.user_id = u.id
       where lower(u.email) = $1 and u.role = 'client' and u.disabled_at is null and cl.status <> 'archived'`, [addr]);
    if (!u) return null;
    const raw = Buffer.from(newToken(), "base64url");
    await c.query("delete from sign_in_code where user_id = $1 and made_by = 'email' and used_at is null", [u.id]);
    await c.query("insert into sign_in_code (code_hash, user_id, made_by, expires_at) values ($1, $2, 'email', now() + interval '15 minutes')", [sha256(raw), u.id]);
    return raw;
  });
  if (made === "slow") return { ok: false, error: "That's a few links already. Check your inbox (and spam), or wait an hour." };
  if (made) {
    const t = made.toString("base64url");
    const sent = await sendEmail(signInEmail(`${appUrl()}/signin/link/${t}`, `signin:${sha256(made).toString("hex").slice(0, 40)}`, addr));
    // Same answer either way, or an outage would tell people which addresses are clients.
    if (!sent.ok) console.error(`sign-in email not sent: ${sent.reason}${sent.detail ? ` (${sent.detail})` : ""}`);
  }
  return { ok: true };
}

/** Is this email link still good? Looking doesn't use it up (mail scanners open links). */
export async function peekEmailLink(token: string): Promise<boolean> {
  const raw = decodeToken(token);
  if (!raw) return false;
  return asLogin(async (c) => Boolean(await one(c, "select 1 from sign_in_code where code_hash = $1 and made_by = 'email' and used_at is null and expires_at > now()", [sha256(raw)])));
}

export async function redeemEmailLink(token: string): Promise<Result> {
  const raw = decodeToken(token);
  const ip = await clientIp();
  const b = [bucket("ip", ip)];
  return asLogin(async (c) => {
    if (await tooMany(c, b, 10, 15)) return { ok: false, error: "Too many tries. Wait 15 minutes and try again." };
    const row = raw ? await one<{ user_id: string }>(c, `
      update sign_in_code set used_at = now()
       where code_hash = $1 and made_by = 'email' and used_at is null and expires_at > now()
         and exists (select 1 from app_user u join client cl on cl.user_id = u.id where u.id = sign_in_code.user_id and u.disabled_at is null and cl.status <> 'archived')
      returning user_id`, [sha256(raw)]) : null;
    if (!row) { await recordFail(c, b); return { ok: false, error: "This link has been used or has run out. Ask for a new one." }; }
    await startSession(c, row.user_id, "client");
    return { ok: true };
  });
}

/* ------------------------------ clients: passkeys ------------------------------ */

/**
 * Face ID, fingerprint or the phone's screen lock. A client adds one from Account once they're in,
 * then signs in with it on that phone (and the home-screen app) with no code. Only the public key
 * is stored. Each ceremony's challenge is kept as SHA-256, works once and lasts 5 minutes.
 */
const rp = () => { const u = new URL(appUrl()); return { id: u.hostname, origin: u.origin }; };
const MAX_PASSKEYS = 10;

async function useChallenge(c: Tx, challenge: string, purpose: "register" | "signin", userId: string | null): Promise<boolean> {
  const r = await c.query(`delete from webauthn_challenge where challenge_hash = $1 and purpose = $2 and expires_at > now()
    and user_id is not distinct from $3`, [sha256(Buffer.from(challenge, "base64url")), purpose, userId]);
  return (r.rowCount ?? 0) === 1;
}
async function keepChallenge(c: Tx, challenge: string, purpose: "register" | "signin", userId: string | null) {
  if (Math.random() < 0.05) await c.query("delete from webauthn_challenge where expires_at < now()");
  await c.query("insert into webauthn_challenge (challenge_hash, purpose, user_id, expires_at) values ($1, $2, $3, now() + interval '5 minutes')",
    [sha256(Buffer.from(challenge, "base64url")), purpose, userId]);
}

export interface PasskeyRow { id: string; label: string; createdAt: string; lastUsedAt: string | null; synced: boolean }

export async function myPasskeys(): Promise<PasskeyRow[]> {
  const s = await getSession();
  if (!s || s.role !== "client") return [];
  return asLogin((c) => all<PasskeyRow>(c, `select id, label, to_char(created_at, 'YYYY-MM-DD') "createdAt", to_char(last_used_at, 'YYYY-MM-DD') "lastUsedAt", backed_up synced
    from passkey where user_id = $1 order by created_at`, [s.userId]));
}

export async function passkeyRegisterOptions(): Promise<{ ok: true; options: PublicKeyCredentialCreationOptionsJSON } | { ok: false; error: string }> {
  const s = await getSession();
  if (!s || s.role !== "client") return { ok: false, error: "Sign in first." };
  return asLogin(async (c) => {
    const have = await all<{ id: string; transports: string[] }>(c, "select id, transports from passkey where user_id = $1", [s.userId]);
    if (have.length >= MAX_PASSKEYS) return { ok: false, error: "That's the most you can have. Remove an old one first." };
    const options = await generateRegistrationOptions({
      rpName: "RDH Coaching", rpID: rp().id, userName: s.email, userDisplayName: s.name,
      userID: new Uint8Array(Buffer.from(s.userId.replace(/-/g, ""), "hex")),
      attestationType: "none",
      excludeCredentials: have.map((h) => ({ id: h.id, transports: h.transports })),
      authenticatorSelection: { residentKey: "required", userVerification: "required" },
      timeout: 120_000,
    });
    await keepChallenge(c, options.challenge, "register", s.userId);
    return { ok: true, options };
  });
}

export async function passkeyRegisterVerify(response: RegistrationResponseJSON, label: string): Promise<Result> {
  const s = await getSession();
  if (!s || s.role !== "client") return { ok: false, error: "Sign in first." };
  return asLogin(async (c) => {
    let v;
    try {
      v = await verifyRegistrationResponse({
        response, expectedOrigin: rp().origin, expectedRPID: rp().id, requireUserVerification: true,
        expectedChallenge: (ch) => useChallenge(c, ch, "register", s.userId),
      });
    } catch {
      return { ok: false, error: "That didn't work. Try again." };
    }
    if (!v.verified) return { ok: false, error: "That didn't work. Try again." };
    const cr = v.registrationInfo.credential;
    const n = await one<{ n: number }>(c, "select count(*)::int n from passkey where user_id = $1", [s.userId]);
    if ((n?.n ?? 0) >= MAX_PASSKEYS) return { ok: false, error: "That's the most you can have. Remove an old one first." };
    const r = await c.query(`insert into passkey (id, user_id, public_key, counter, transports, device_type, backed_up, label)
      values ($1, $2, $3, $4, $5, $6, $7, $8) on conflict (id) do nothing`,
      [cr.id, s.userId, Buffer.from(cr.publicKey), cr.counter, cr.transports ?? [], v.registrationInfo.credentialDeviceType, v.registrationInfo.credentialBackedUp, String(label ?? "").trim().slice(0, 60)]);
    if (!r.rowCount) return { ok: false, error: "This phone already has one." };
    return { ok: true };
  });
}

export async function removePasskey(id: string): Promise<Result> {
  const s = await getSession();
  if (!s || s.role !== "client" || typeof id !== "string") return { ok: false, error: "Sign in first." };
  const r = await asLogin((c) => c.query("delete from passkey where id = $1 and user_id = $2", [id, s.userId]));
  return r.rowCount ? { ok: true } : { ok: false, error: "Couldn't find that one." };
}

/** No email or name needed: the phone offers the passkeys it has for this site. */
export async function passkeySignInOptions(): Promise<{ ok: true; options: PublicKeyCredentialRequestOptionsJSON } | { ok: false; error: string }> {
  const ip = await clientIp();
  return asLogin(async (c) => {
    if (await tooMany(c, [bucket("ip", ip)], 20, 15)) return { ok: false, error: "Too many tries. Wait 15 minutes and try again." };
    const options = await generateAuthenticationOptions({ rpID: rp().id, userVerification: "required", timeout: 120_000 });
    await keepChallenge(c, options.challenge, "signin", null);
    return { ok: true, options };
  });
}

export async function passkeySignIn(response: AuthenticationResponseJSON): Promise<Result> {
  const ip = await clientIp();
  const b = [bucket("ip", ip)];
  const fail = "That passkey didn't work. Sign in with a code from Rhys instead, then add it again.";
  return asLogin(async (c) => {
    if (await tooMany(c, b, 20, 15)) return { ok: false, error: "Too many tries. Wait 15 minutes and try again." };
    const id = typeof response?.id === "string" ? response.id : "";
    const pk = id ? await one<{ id: string; user_id: string; public_key: Buffer; counter: string; transports: string[] }>(c, `
      select p.id, p.user_id, p.public_key, p.counter::text, p.transports from passkey p
        join app_user u on u.id = p.user_id and u.disabled_at is null and u.role = 'client'
        join client cl on cl.user_id = u.id and cl.status <> 'archived'
       where p.id = $1`, [id]) : null;
    if (!pk) { await recordFail(c, b); return { ok: false, error: fail }; }
    let v;
    try {
      v = await verifyAuthenticationResponse({
        response, expectedOrigin: rp().origin, expectedRPID: rp().id, requireUserVerification: true,
        expectedChallenge: (ch) => useChallenge(c, ch, "signin", null),
        credential: { id: pk.id, publicKey: new Uint8Array(pk.public_key), counter: Number(pk.counter), transports: pk.transports },
      });
    } catch {
      await recordFail(c, b);
      return { ok: false, error: fail };
    }
    if (!v.verified) { await recordFail(c, b); return { ok: false, error: fail }; }
    await c.query("update passkey set counter = $2, last_used_at = now(), backed_up = $3 where id = $1", [pk.id, v.authenticationInfo.newCounter, v.authenticationInfo.credentialBackedUp]);
    await startSession(c, pk.user_id, "client");
    return { ok: true };
  });
}

/** Sign a client out everywhere (Rhys pauses or archives them, or they lost a phone). */
export async function endClientSessions(coach: Who, clientId: string) {
  const cl = await asUser(coach, (c) => one<{ user_id: string | null }>(c, "select user_id from client where id = $1", [clientId]));
  if (!cl?.user_id) return;
  await asLogin((c) => c.query("update auth_session set revoked_at = now() where user_id = $1 and revoked_at is null", [cl.user_id]));
}

/* ------------------------------ Rhys's calendar feed ------------------------------ */

/**
 * A private .ics link for Rhys's phone calendar. The token is 32 random bytes; only its SHA-256 is
 * kept, so the link is shown once when it's made. Making a new one stops the old one working.
 */
export async function calendarFeedMadeAt(coach: Who): Promise<string | null> {
  if (coach.role !== "coach") return null;
  const r = await asLogin((c) => one<{ at: string }>(c, "select to_char(created_at, 'YYYY-MM-DD') at from calendar_feed where coach_id = $1", [coach.userId]));
  return r?.at ?? null;
}

export async function newCalendarFeed(coach: Who): Promise<{ ok: true; token: string } | { ok: false }> {
  if (coach.role !== "coach") return { ok: false };
  const token = newToken();
  const n = await asLogin(async (c) => (await c.query(`
    insert into calendar_feed (coach_id, token_hash) select user_id, $2 from coach where user_id = $1
    on conflict (coach_id) do update set token_hash = excluded.token_hash, created_at = now()`, [coach.userId, tokenHash(token)])).rowCount ?? 0);
  return n ? { ok: true, token } : { ok: false };
}

export async function stopCalendarFeed(coach: Who): Promise<void> {
  if (coach.role !== "coach") return;
  await asLogin((c) => c.query("delete from calendar_feed where coach_id = $1", [coach.userId]));
}

/** Whose feed a token is, or null. The feed itself is then read as that coach, through RLS. */
export async function coachForCalendarToken(token: string): Promise<Who | null> {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const r = await asLogin((c) => one<{ coach_id: string }>(c, `
    select f.coach_id from calendar_feed f join app_user u on u.id = f.coach_id and u.disabled_at is null where f.token_hash = $1`, [tokenHash(token)]));
  return r ? { userId: r.coach_id, role: "coach" } : null;
}
