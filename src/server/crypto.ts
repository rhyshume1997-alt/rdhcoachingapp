/**
 * Tokens, passwords and authenticator codes. Node's crypto only, no extra dependencies.
 * Pure functions (no database), so they're unit tested directly.
 */
import { createHash, createHmac, randomBytes, randomUUID, scrypt as scryptCb, timingSafeEqual } from "node:crypto";

export const uuid = () => randomUUID();
export const sha256 = (v: string | Buffer) => createHash("sha256").update(v).digest();

/** 32 random bytes as URL-safe text: for invite links and session cookies. */
export const newToken = () => randomBytes(32).toString("base64url");
export const tokenHash = (token: string) => sha256(Buffer.from(token, "utf8"));

/**
 * Sign-in codes people type: 8 characters from an alphabet with nothing that looks alike
 * (no 0/O, 1/I/L, 5/S, 2/Z), shown as XXXX-XXXX. About 40 bits; each code allows 5 wrong
 * guesses and every IP is rate limited, so guessing isn't practical.
 */
const CODE_ALPHABET = "346789ABCDEFGHJKMNPQRTUVWXY";
export function newCode(): string {
  const bytes = randomBytes(8);
  let s = "";
  for (const b of bytes) s += CODE_ALPHABET[b % CODE_ALPHABET.length];
  return `${s.slice(0, 4)}-${s.slice(4)}`;
}
/** Uppercases, drops spaces and dashes, maps common mix-ups, so "k7m2 q9w4" works. */
export function normaliseCode(input: string): string {
  const s = input.toUpperCase().replace(/[\s-]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1").replace(/S/g, "5").replace(/Z/g, "2");
  return s.length === 8 ? `${s.slice(0, 4)}-${s.slice(4)}` : s;
}
export const codeHash = (code: string) => sha256(`code:${normaliseCode(code)}`);

/* ------------------------------ passwords (scrypt) ------------------------------ */

const N = 2 ** 15, R = 8, P = 1, KEYLEN = 32;
function scrypt(pw: string, salt: Buffer, n: number, r: number, p: number): Promise<Buffer> {
  return new Promise((res, rej) => scryptCb(pw.normalize("NFKC"), salt, KEYLEN, { N: n, r, p, maxmem: 128 * n * r * 2 }, (e, k) => (e ? rej(e) : res(k))));
}
export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(pw, salt, N, R, P);
  return `scrypt$${N}$${R}$${P}$${salt.toString("base64")}$${key.toString("base64")}`;
}
export async function verifyPassword(pw: string, stored: string): Promise<boolean> {
  const [alg, n, r, p, salt, key] = stored.split("$");
  if (alg !== "scrypt" || !salt || !key) return false;
  const want = Buffer.from(key, "base64");
  const got = await scrypt(pw, Buffer.from(salt, "base64"), Number(n), Number(r), Number(p));
  return got.length === want.length && timingSafeEqual(got, want);
}
/** Rhys's password: long beats clever. */
export function passwordProblem(pw: string): string | null {
  if (pw.length < 12) return "Use at least 12 characters. A few words together is fine.";
  if (pw.length > 200) return "That's too long.";
  if (/^(.)\1+$/.test(pw)) return "That's one character repeated.";
  return null;
}

/* ------------------------------ authenticator codes (TOTP, RFC 6238) ------------------------------ */

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export function base32(buf: Buffer): string {
  let bits = 0, value = 0, out = "";
  for (const b of buf) {
    value = (value << 8) | b; bits += 8;
    while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}
export const newTotpSecret = () => randomBytes(20);

/** The 6-digit code for a 30-second step. */
export function totpAt(secret: Buffer, step: number): string {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(step));
  const h = createHmac("sha1", secret).update(msg).digest();
  const o = h[h.length - 1]! & 0xf;
  const n = ((h[o]! & 0x7f) << 24) | (h[o + 1]! << 16) | (h[o + 2]! << 8) | h[o + 3]!;
  return String(n % 1_000_000).padStart(6, "0");
}
export const stepOf = (ms: number) => Math.floor(ms / 30_000);

/**
 * Checks a code against the current step and one either side (phone clocks drift). Returns the
 * step it matched, so the caller can refuse a code that's already been used (`lastStep`).
 */
export function checkTotp(secret: Buffer, code: string, nowMs: number, lastStep = 0): number | null {
  const c = code.replace(/\s/g, "");
  if (!/^\d{6}$/.test(c)) return null;
  const now = stepOf(nowMs);
  for (const s of [now, now - 1, now + 1]) {
    if (s <= lastStep) continue;
    const want = Buffer.from(totpAt(secret, s));
    if (timingSafeEqual(want, Buffer.from(c))) return s;
  }
  return null;
}
export function otpauthUrl(secret: Buffer, account: string, issuer = "RDH Coaching"): string {
  return `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(account)}?secret=${base32(secret)}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
}

/** A stable uuid from text (for a logged set: session id + the phone's set id). */
export function uuidFrom(text: string): string {
  const h = sha256(`rdh:${text}`);
  h[6] = (h[6]! & 0x0f) | 0x50; // version 5 layout
  h[8] = (h[8]! & 0x3f) | 0x80;
  const x = h.subarray(0, 16).toString("hex");
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
}
export const isUuid = (s: unknown): s is string => typeof s === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
