import { blankExercise, exerciseProblems, type ExerciseInput } from "./exercise-input";

/**
 * Rhys's exercise spreadsheet: a CSV from Google Sheets, Excel or Numbers. Rows are matched to
 * his library by name. A new name adds an exercise; a name he already has updates it, and a
 * blank cell keeps what's there. Nothing is saved until he's seen the preview and said so.
 */

export const MAX_IMPORT_ROWS = 500;

type Field = "name" | "equipment" | "loading" | "pattern" | "incrementKg" | "movement" | "kit" | "primary" | "secondary" | "cues" | "demoUrl" | "compound" | "restPause" | "cluster";

const COLUMNS: { field: Field; header: string; aliases: string[] }[] = [
  { field: "name", header: "Name", aliases: ["name", "exercise", "exercisename"] },
  { field: "equipment", header: "Equipment", aliases: ["equipment"] },
  { field: "loading", header: "Weight counted as", aliases: ["weightcountedas", "howweightiscounted", "loading"] },
  { field: "pattern", header: "Pattern", aliases: ["pattern"] },
  { field: "incrementKg", header: "Smallest jump (kg)", aliases: ["smallestjumpkg", "smallestjump", "incrementkg", "increment"] },
  { field: "movement", header: "Movement", aliases: ["movement"] },
  { field: "kit", header: "Kit", aliases: ["kit"] },
  { field: "primary", header: "Main muscles", aliases: ["mainmuscles", "primarymuscles", "primary"] },
  { field: "secondary", header: "Other muscles", aliases: ["othermuscles", "secondarymuscles", "secondary"] },
  { field: "cues", header: "Cues", aliases: ["cues"] },
  { field: "demoUrl", header: "Demo link", aliases: ["demolink", "demourl", "demo", "link"] },
  { field: "compound", header: "Compound", aliases: ["compound"] },
  { field: "restPause", header: "Rest-pause OK", aliases: ["restpauseok", "restpause"] },
  { field: "cluster", header: "Cluster OK", aliases: ["clusterok", "cluster"] },
];

const LOADING_WORDS: Record<string, ExerciseInput["loading"]> = {
  total: "bilateral_total", totalweight: "bilateral_total", bilateraltotal: "bilateral_total",
  perdumbbell: "per_hand_pair", perhandpair: "per_hand_pair", pair: "per_hand_pair",
  perside: "unilateral_per_side", unilateralperside: "unilateral_per_side",
  bodyweight: "bodyweight", bodyweightadded: "bodyweight",
  assisted: "assisted",
  platesperside: "plate_loaded_per_side", plateloadedperside: "plate_loaded_per_side",
};
const LOADING_LABEL: Record<ExerciseInput["loading"], string> = {
  bilateral_total: "Total", per_hand_pair: "Per dumbbell", unilateral_per_side: "Per side",
  bodyweight: "Bodyweight", assisted: "Assisted", plate_loaded_per_side: "Plates per side",
};
const PATTERN_WORDS = new Set(["push", "pull", "legs", "hinge", "delts", "arms", "core"]);

const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/* ------------------------------ CSV text ------------------------------ */

/** Splits CSV text into rows of cells. Handles quotes, "" inside quotes, CRLF, a BOM, and ; or tab files. */
export function parseCsv(text: string): string[][] {
  const t = text.replace(/^﻿/, "");
  const delim = guessDelimiter(t);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i]!;
    if (quoted) {
      if (ch === '"') {
        if (t[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
      } else cell += ch;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === delim) { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && t[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

function guessDelimiter(t: string): string {
  const first = t.split(/\r?\n/, 1)[0] ?? "";
  const count = (d: string) => first.split(d).length - 1;
  const best = [",", ";", "\t"].map((d) => [d, count(d)] as const).sort((a, b) => b[1] - a[1])[0]!;
  return best[1] > 0 ? best[0] : ",";
}

const cellOut = (v: string) => {
  // a cell starting with = + - @ would run as a formula in Excel: a leading ' keeps it text
  const safe = /^[=+\-@]/.test(v) ? `'${v}` : v;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
const cellIn = (v: string) => (/^'[=+\-@]/.test(v) ? v.slice(1) : v).trim();

/* ------------------------------ writing ------------------------------ */

function toCells(e: ExerciseInput): string[] {
  const yes = (b: boolean) => (b ? "yes" : "no");
  const vals: Record<Field, string> = {
    name: e.name, equipment: e.equipment, loading: LOADING_LABEL[e.loading], pattern: e.pattern, incrementKg: String(e.incrementKg),
    movement: e.movement, kit: e.kit, primary: e.primary.join(", "), secondary: e.secondary.join(", "), cues: e.cues.join(" | "),
    demoUrl: e.demoUrl, compound: yes(e.compound), restPause: yes(e.techniques.includes("rest_pause")), cluster: yes(e.techniques.includes("cluster")),
  };
  return COLUMNS.map((c) => vals[c.field]);
}

const toText = (rows: string[][]) => rows.map((r) => r.map(cellOut).join(",")).join("\r\n") + "\r\n";

/** Rhys's library as a spreadsheet, to edit and upload again. */
export function exercisesToCsv(list: ExerciseInput[]): string {
  return toText([COLUMNS.map((c) => c.header), ...list.map(toCells)]);
}

/** An empty sheet with the right columns and two worked rows. Rows named "e.g. …" are never imported. */
export function exerciseCsvTemplate(): string {
  const eg = (p: Partial<ExerciseInput>): ExerciseInput => ({ ...blankExercise(), ...p });
  return toText([
    COLUMNS.map((c) => c.header),
    toCells(eg({ name: "e.g. Goblet squat", equipment: "Dumbbell", loading: "bilateral_total", pattern: "legs", incrementKg: 2, movement: "squat", kit: "dumbbells",
      primary: ["quads", "glutes"], cues: ["Hold the bell at your chest", "Sit between your heels", "Drive up through the whole foot"], compound: true })),
    toCells(eg({ name: "e.g. Cable lateral raise", equipment: "Cable", loading: "unilateral_per_side", pattern: "delts", incrementKg: 1.25, movement: "lateral raise", kit: "cable stack",
      primary: ["side_delts"], cues: ["Lead with the elbow", "Stop at shoulder height"], demoUrl: "https://youtu.be/xxxxxxxxxxx", techniques: ["rest_pause"] })),
  ]);
}

/* ------------------------------ reading ------------------------------ */

export interface ImportRow {
  line: number;
  name: string;
  action: "add" | "update" | "same" | "skip";
  input?: ExerciseInput;
  problems: string[];
}
export interface ImportPreview { rows: ImportRow[]; ignoredColumns: string[]; problem?: string }

const list = (s: string) => s.split(/[,;|]/).map((x) => x.trim().toLowerCase().replace(/\s+/g, "_")).filter(Boolean);
const cuesOf = (s: string) => s.split(/\s*\|\s*|\n/).map((x) => x.trim()).filter(Boolean);
function yesNo(s: string): boolean | null {
  const k = key(s);
  if (["yes", "y", "true", "1", "x"].includes(k)) return true;
  if (["no", "n", "false", "0"].includes(k)) return false;
  return null;
}
const same = (a: ExerciseInput, b: ExerciseInput) => JSON.stringify({ ...a, archived: undefined }) === JSON.stringify({ ...b, archived: undefined });

/**
 * Reads the sheet against Rhys's current library (by name, ignoring case) and says what would
 * happen to each row. Rows with problems are shown and left out; nothing here saves anything.
 */
export function previewExerciseCsv(text: string, library: ExerciseInput[]): ImportPreview {
  const table = parseCsv(text).filter((r) => r.some((c) => c.trim()));
  if (!table.length) return { rows: [], ignoredColumns: [], problem: "That file's empty." };
  const header = table[0]!;
  const fieldAt = new Map<Field, number>();
  const ignoredColumns: string[] = [];
  header.forEach((h, i) => {
    const col = COLUMNS.find((c) => c.aliases.includes(key(h)));
    if (col && !fieldAt.has(col.field)) fieldAt.set(col.field, i);
    else if (h.trim()) ignoredColumns.push(h.trim());
  });
  if (!fieldAt.has("name")) return { rows: [], ignoredColumns, problem: "There's no Name column. Start from the template so the columns match." };
  const body = table.slice(1);
  if (body.length > MAX_IMPORT_ROWS) return { rows: [], ignoredColumns, problem: `That's ${body.length} rows. Up to ${MAX_IMPORT_ROWS} at a time.` };

  const byName = new Map(library.map((e) => [e.name.trim().toLowerCase(), e]));
  const seen = new Map<string, number>();
  const rows: ImportRow[] = body.map((cells, i) => {
    const line = i + 2;
    const get = (f: Field) => { const at = fieldAt.get(f); return at == null ? "" : cellIn(cells[at] ?? ""); };
    const name = get("name");
    if (/^e\.g\./i.test(name)) return { line, name, action: "skip", problems: [] };
    const problems: string[] = [];
    if (!name) return { line, name: "", action: "skip", problems: ["No name, so this row's left out."] };
    const k = name.toLowerCase();
    if (seen.has(k)) return { line, name, action: "skip", problems: [`${name} is already on line ${seen.get(k)}.`] };
    seen.set(k, line);

    const had = byName.get(k);
    const e: ExerciseInput = had ? { ...had, primary: [...had.primary], secondary: [...had.secondary], cues: [...had.cues], techniques: [...had.techniques] } : { ...blankExercise(), name };
    const set = <F extends Field>(f: F, apply: (v: string) => void) => { const v = get(f); if (v) apply(v); };
    set("equipment", (v) => { e.equipment = v; });
    set("loading", (v) => {
      const l = LOADING_WORDS[key(v)];
      if (l) e.loading = l; else problems.push(`Weight counted as "${v}" isn't one of: total, per dumbbell, per side, bodyweight, assisted, plates per side.`);
    });
    set("pattern", (v) => {
      if (PATTERN_WORDS.has(key(v))) e.pattern = key(v) as ExerciseInput["pattern"]; else problems.push(`Pattern "${v}" isn't one of: push, pull, legs, hinge, delts, arms, core.`);
    });
    if (!had && !get("pattern")) problems.push("Add a pattern: push, pull, legs, hinge, delts, arms or core.");
    set("incrementKg", (v) => { const n = Number(v.replace(/kg$/i, "").replace(",", ".")); if (Number.isFinite(n)) e.incrementKg = n; else problems.push(`Smallest jump "${v}" isn't a number.`); });
    set("movement", (v) => { e.movement = v; });
    set("kit", (v) => { e.kit = v; });
    set("primary", (v) => { e.primary = list(v).slice(0, 6); });
    set("secondary", (v) => { e.secondary = list(v).slice(0, 6); });
    set("cues", (v) => { e.cues = cuesOf(v); });
    set("demoUrl", (v) => { e.demoUrl = v; });
    set("compound", (v) => { const b = yesNo(v); if (b == null) problems.push(`Compound should be yes or no.`); else e.compound = b; });
    for (const [f, t] of [["restPause", "rest_pause"], ["cluster", "cluster"]] as const) {
      set(f, (v) => {
        const b = yesNo(v);
        if (b == null) problems.push(`${f === "restPause" ? "Rest-pause OK" : "Cluster OK"} should be yes or no.`);
        else e.techniques = b ? [...new Set([...e.techniques, t])] : e.techniques.filter((x) => x !== t);
      });
    }
    problems.push(...exerciseProblems(e));
    if (problems.length) return { line, name, action: had ? "update" : "add", problems };
    if (had && same(had, e)) return { line, name, action: "same", problems: [] };
    return { line, name, action: had ? "update" : "add", input: e, problems: [] };
  });
  return { rows, ignoredColumns };
}

/** Just the rows that will be saved. */
export const importable = (p: ImportPreview): ExerciseInput[] => p.rows.flatMap((r) => (r.input && !r.problems.length ? [r.input] : []));
