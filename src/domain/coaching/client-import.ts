import { parseCsv } from "../training/exercise-csv";

/**
 * Bringing Rhys's clients across from another app (Kahunas) as a CSV. Each row becomes a client
 * who hasn't joined yet: name, email, tier, start date, date of birth, and their start and latest
 * weight if they look like kg. Nobody hears anything until Rhys sends their invite himself.
 * Nothing here saves anything; it only says what would happen.
 */

export const MAX_CLIENT_IMPORT = 200;
export const KG_MIN = 25;
export const KG_MAX = 350;

type Field = "first" | "last" | "name" | "email" | "pkg" | "since" | "dob" | "startKg" | "currentKg";
const COLUMNS: { field: Field; aliases: string[] }[] = [
  { field: "first", aliases: ["firstname", "first", "forename"] },
  { field: "last", aliases: ["lastname", "last", "surname"] },
  { field: "name", aliases: ["name", "fullname", "client", "clientname"] },
  { field: "email", aliases: ["email", "emailaddress"] },
  { field: "pkg", aliases: ["package", "tier", "plan"] },
  { field: "since", aliases: ["clientsince", "startdate", "started", "coachingstartdate", "since", "startedon"] },
  { field: "dob", aliases: ["dateofbirth", "dob", "birthday", "born"] },
  { field: "startKg", aliases: ["startkg", "startweight", "startweightkg"] },
  { field: "currentKg", aliases: ["currentkg", "currentweight", "currentweightkg", "latestweight", "weightkg", "weight"] },
];
const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const cellIn = (v: string) => (/^'[=+\-@]/.test(v) ? v.slice(1) : v).trim();

export const emailOk = (e: string) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e) && e.length <= 200;

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const real = (y: number, m: number, d: number): string | null => {
  const t = new Date(Date.UTC(y, m - 1, d));
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d) return null;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
};

/** 2025-08-24, 24/08/2025 (UK order) or Aug 24, 2025. Anything else is null, never guessed. */
export function readDate(s: string): string | null {
  const v = s.trim();
  let m = v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return real(+m[1]!, +m[2]!, +m[3]!);
  m = v.match(/^(\d{1,2})[/.](\d{1,2})[/.](\d{4})$/);
  if (m) return real(+m[3]!, +m[2]!, +m[1]!);
  m = v.match(/^([A-Za-z]{3})[a-z]*\.? (\d{1,2}),? (\d{4})$/);
  if (m) { const mo = MONTHS.indexOf(m[1]!.toLowerCase()); return mo < 0 ? null : real(+m[3]!, mo + 1, +m[2]!); }
  m = v.match(/^(\d{1,2}) ([A-Za-z]{3})[a-z]* (\d{4})$/);
  if (m) { const mo = MONTHS.indexOf(m[2]!.toLowerCase()); return mo < 0 ? null : real(+m[3]!, mo + 1, +m[1]!); }
  return null;
}

/** A weight in kg, only if it's believable. Stone or pounds are left out rather than converted. */
export function readKg(s: string): number | null {
  const v = s.trim().replace(/\s*kg$/i, "").replace(",", ".");
  if (!v) return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= KG_MIN && n <= KG_MAX ? Math.round(n * 100) / 100 : null;
}

export interface ClientImportInput {
  /** their full name, as in the sheet */
  name: string;
  /** what the app calls them: the First name column, or the first word of Name */
  first?: string | null;
  email: string;
  tierId: string | null;
  startedOn: string | null;
  dob: string | null;
  startKg: number | null;
  currentKg: number | null;
}

export interface ClientImportRow {
  line: number;
  action: "add" | "exists" | "skip";
  name: string;
  /** what the app calls them (stored as their preferred name); the full name is kept alongside */
  first: string;
  email: string;
  pkg: string;
  startedOn: string | null;
  dob: string | null;
  startKg: number | null;
  currentKg: number | null;
  /** Why the row's left out. */
  problems: string[];
  /** Kept, but something in it was dropped. */
  warnings: string[];
}
export interface ClientImportPreview { rows: ClientImportRow[]; packages: string[]; ignoredColumns: string[]; problem?: string }

export function previewClientCsv(text: string, existingEmails: string[], today: string): ClientImportPreview {
  const table = parseCsv(text).filter((r) => r.some((c) => c.trim()));
  if (!table.length) return { rows: [], packages: [], ignoredColumns: [], problem: "That file's empty." };
  const header = table[0]!;
  const at = new Map<Field, number>();
  const ignoredColumns: string[] = [];
  header.forEach((h, i) => {
    const col = COLUMNS.find((c) => c.aliases.includes(key(h)));
    if (col && !at.has(col.field)) at.set(col.field, i);
    else if (h.trim()) ignoredColumns.push(h.trim());
  });
  if (!at.has("email")) return { rows: [], packages: [], ignoredColumns, problem: "There's no Email column, so I can't tell who's who." };
  if (!at.has("first") && !at.has("name")) return { rows: [], packages: [], ignoredColumns, problem: "There's no name column. Use First name (and Last name) or Name." };
  const body = table.slice(1);
  if (body.length > MAX_CLIENT_IMPORT) return { rows: [], packages: [], ignoredColumns, problem: `That's ${body.length} rows. Up to ${MAX_CLIENT_IMPORT} at a time.` };

  const have = new Set(existingEmails.map((e) => e.trim().toLowerCase()));
  const seen = new Map<string, number>();
  const rows = body.map((cells, i): ClientImportRow => {
    const line = i + 2;
    const get = (f: Field) => { const n = at.get(f); return n == null ? "" : cellIn(cells[n] ?? ""); };
    const name = (get("name") || `${get("first")} ${get("last")}`).replace(/\s+/g, " ").trim();
    const email = get("email").toLowerCase();
    const pkg = get("pkg");
    const first = (get("first").replace(/\s+/g, " ").trim() || firstNameOf(name)).slice(0, 60);
    const base = { line, name, first, email, pkg, startedOn: null, dob: null, startKg: null, currentKg: null, problems: [] as string[], warnings: [] as string[] };
    if (!name) return { ...base, action: "skip", problems: ["No name."] };
    if (name.length > 60) return { ...base, action: "skip", problems: ["That name's over 60 letters."] };
    if (!emailOk(email)) return { ...base, action: "skip", problems: [email ? `"${email}" doesn't look like an email.` : "No email."] };
    if (seen.has(email)) return { ...base, action: "skip", problems: [`Same email as line ${seen.get(email)}.`] };
    seen.set(email, line);
    if (have.has(email)) return { ...base, action: "exists", problems: ["Already one of your clients."] };

    const warnings: string[] = [];
    const date = (f: "since" | "dob", label: string) => {
      const raw = get(f);
      if (!raw) return null;
      const d = readDate(raw);
      if (!d) { warnings.push(`${label} "${raw}" isn't a date I can read, so it's left out.`); return null; }
      if (d > today) { warnings.push(`${label} is in the future, so it's left out.`); return null; }
      return d;
    };
    const kg = (f: "startKg" | "currentKg", label: string) => {
      const raw = get(f);
      if (!raw) return null;
      const n = readKg(raw);
      if (n == null) warnings.push(`${label} ${raw} doesn't look like kg, so it's left out.`);
      return n;
    };
    const startedOn = date("since", "Start date");
    const dob = date("dob", "Date of birth");
    const startKg = kg("startKg", "Start weight");
    let currentKg = kg("currentKg", "Current weight");
    if (startKg != null && currentKg != null && (currentKg > startKg * 1.4 || currentKg < startKg * 0.6)) {
      warnings.push(`Current weight ${currentKg} is a long way from the start (${startKg}), so it's left out. Worth checking.`);
      currentKg = null;
    }
    if (startKg != null && !startedOn) warnings.push("Start weight's left out because there's no start date to put it on.");
    return { ...base, action: "add", startedOn, dob, startKg: startedOn ? startKg : null, currentKg, warnings };
  });
  const packages = [...new Set(rows.filter((r) => r.action === "add").map((r) => r.pkg))].sort();
  return { rows, packages, ignoredColumns };
}

/** What gets sent to the server for the rows Rhys ticked, with each package's tier. */
export function toImport(rows: ClientImportRow[], tierFor: Record<string, string | null>): ClientImportInput[] {
  return rows.filter((r) => r.action === "add").map((r) => ({
    name: r.name, first: r.first, email: r.email, tierId: tierFor[r.pkg] ?? null,
    startedOn: r.startedOn, dob: r.dob, startKg: r.startKg, currentKg: r.currentKg,
  }));
}

/** The first word of a full name: what the app calls someone when the sheet only has Name. */
export const firstNameOf = (name: string) => name.trim().split(/\s+/)[0] ?? "";

/** The same checks again on the server, since anything can be posted. */
export function importInputProblem(x: ClientImportInput, today: string): string | null {
  if (!x || typeof x !== "object") return "A row's broken.";
  const name = typeof x.name === "string" ? x.name.trim() : "";
  if (!name || name.length > 60) return "A row has no name.";
  if (x.first != null && (typeof x.first !== "string" || !x.first.trim() || x.first.trim().length > 60)) return `${name}: the first name's wrong.`;
  if (typeof x.email !== "string" || !emailOk(x.email.trim().toLowerCase())) return `${name}: that email doesn't look right.`;
  for (const d of [x.startedOn, x.dob]) {
    if (d == null) continue;
    if (typeof d !== "string" || readDate(d) !== d || d > today) return `${name}: a date's wrong.`;
  }
  for (const n of [x.startKg, x.currentKg]) {
    if (n == null) continue;
    if (typeof n !== "number" || !(n >= KG_MIN && n <= KG_MAX)) return `${name}: a weight doesn't look like kg.`;
  }
  if (x.startKg != null && !x.startedOn) return `${name}: a start weight needs a start date.`;
  return null;
}
