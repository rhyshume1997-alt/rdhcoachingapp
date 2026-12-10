/**
 * One way to write dates on Rhys's side: en-GB, short, never ISO.
 * A plain date ("2026-12-13") is a calendar day, so it's read at noon UTC and never shifts.
 * A timestamp is shown as the time in London.
 */
export type DateStyle = "short" | "day" | "long" | "year" | "time";

const OPTS: Record<DateStyle, Intl.DateTimeFormatOptions> = {
  short: { day: "numeric", month: "short" },                                   // 13 Dec
  day: { weekday: "short", day: "numeric", month: "short" },                   // Sun 13 Dec
  long: { weekday: "long", day: "numeric", month: "long" },                     // Sunday 13 December
  year: { day: "numeric", month: "short", year: "numeric" },                   // 13 Dec 2026
  time: { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }, // Sun 13 Dec, 14:00
};

const DAY_ONLY = /^\d{4}-\d{2}-\d{2}$/;

export function fmtDate(iso: string | null | undefined, style: DateStyle = "short"): string {
  if (!iso) return "";
  const dayOnly = DAY_ONLY.test(iso);
  const d = new Date(dayOnly ? `${iso}T12:00:00Z` : iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-GB", { ...OPTS[style], timeZone: dayOnly ? "UTC" : "Europe/London" });
}

/** Whole days from a to b (plain dates or timestamps), by London calendar day. */
export function daysBetween(a: string, b: string): number {
  const day = (iso: string) => (DAY_ONLY.test(iso) ? iso : new Date(iso).toLocaleDateString("en-CA", { timeZone: "Europe/London" }));
  return Math.round((Date.parse(`${day(b)}T12:00:00Z`) - Date.parse(`${day(a)}T12:00:00Z`)) / 86_400_000);
}
