/**
 * What Rhys sees next to a number answer: the change since the client's previous check-in.
 * Only from two real answers to the same question. Nothing is guessed or filled in.
 */

const asNumber = (v: unknown): number | null => {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  return null;
};

const decimals = (n: number) => {
  const s = String(n);
  const i = s.indexOf(".");
  return i < 0 ? 0 : Math.min(2, s.length - i - 1);
};

/** "−0.4", "+1" or "same", or null if either answer is missing or not a number. */
export function numberChange(current: unknown, previous: unknown): string | null {
  const a = asNumber(current), b = asNumber(previous);
  if (a == null || b == null) return null;
  const places = Math.max(decimals(a), decimals(b));
  const diff = Number((a - b).toFixed(places));
  if (diff === 0) return "same";
  const text = Math.abs(diff).toFixed(places);
  return diff > 0 ? `+${text}` : `−${text}`;
}

/** "last week" when the previous one was due 7 days before, otherwise null (say the date instead). */
export function previousLabel(dueOn: string, prevDueOn: string): string | null {
  const days = Math.round((Date.parse(`${dueOn}T12:00:00Z`) - Date.parse(`${prevDueOn}T12:00:00Z`)) / 86_400_000);
  return days === 7 ? "last week" : null;
}
