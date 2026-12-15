/**
 * Bringing paid people into a group and sending each their login. Plain rules, tested without a
 * database. Rhys sends every message himself: the app only makes the link and fills in the words.
 */
import { emailOk } from "./client-import";

export const MAX_SIGNUPS_AT_ONCE = 60;
export const INVITE_MESSAGE_MAX = 3000;

export const DEFAULT_INVITE_MESSAGE = `Hey {name},

Welcome to Shred 8, really glad you're in
Here's your login, tap it on your phone and follow the steps:
{link}

It works once and runs out in 7 days, so do it today if you can
Once you're in, your group page has the call dates and the WhatsApp link

Any problem getting in, just tell me

Rhys`;

export interface Signup { name: string; email: string }
export interface SignupParse { people: Signup[]; problems: string[] }

/**
 * Turns pasted lines into people. Each line is "Name, email" (comma, tab, semicolon or just a space
 * before the email), or only an email, in which case the name is the bit before the @. Anyone twice
 * is dropped; a line that can't be read is reported with its number.
 */
export function parseSignups(text: string): SignupParse {
  const people: Signup[] = [], problems: string[] = [];
  const seen = new Set<string>();
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!line) return;
    const m = line.match(/[^\s,;<>\t]+@[^\s,;<>\t]+/);
    if (!m) { problems.push(`Line ${i + 1}: no email address`); return; }
    const email = m[0].toLowerCase().replace(/[.,;]+$/, "");
    if (!emailOk(email)) { problems.push(`Line ${i + 1}: that email doesn't look right`); return; }
    let name = line.replace(m[0], "").replace(/[<>,;\t]+/g, " ").replace(/\s+/g, " ").trim();
    if (!name) name = email.split("@")[0]!.replace(/[._-]+/g, " ").replace(/^\w/, (c) => c.toUpperCase());
    name = name.split(" ")[0]!; // first name, like the rest of the app
    if (name.length > 60) { problems.push(`Line ${i + 1}: the name is too long`); return; }
    if (seen.has(email)) return;
    seen.add(email);
    people.push({ name, email });
  });
  if (people.length > MAX_SIGNUPS_AT_ONCE) problems.push(`Up to ${MAX_SIGNUPS_AT_ONCE} at a time.`);
  return { people, problems };
}

/** puts a person's first name and their one-time link into the message */
export function fillInviteMessage(template: string, name: string, link: string): string {
  return (template.trim() ? template : DEFAULT_INVITE_MESSAGE).replaceAll("{name}", name).replaceAll("{link}", link);
}

const BANNED = ["whole", "lands", "quiet", "quietly", "proper"];

/**
 * Rhys's wording rules for what goes out in his name: commas and line breaks only (no full stops),
 * no em dashes, and a few words he never uses. Links and {placeholders} are left alone. Returns what
 * to fix, so the screen can warn without blocking him.
 */
export function wordingProblems(text: string): string[] {
  const out: string[] = [];
  const plain = text.replace(/https?:\/\/\S+/g, " ").replace(/\{[a-z]+\}/g, " ");
  if (/[.](\s|$)/.test(plain)) out.push("Has a full stop. Use a comma or a line break");
  if (/[—–]/.test(plain)) out.push("Has a dash. Use a comma");
  for (const w of BANNED) if (new RegExp(`\\b${w}\\b`, "i").test(plain)) out.push(`Uses "${w}"`);
  return out;
}
