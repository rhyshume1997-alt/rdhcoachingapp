/**
 * Half-written replies, kept in this tab only (sessionStorage) so moving between clients or
 * reloading doesn't lose them. Gone when they're sent, when the tab closes, or on signing out.
 */
const PRE = "rdh:draft:";
export function readDraft<T>(key: string): T | null {
  try { return JSON.parse(sessionStorage.getItem(PRE + key) ?? "null") as T | null; } catch { return null; }
}
export function writeDraft(key: string, v: unknown | null): void {
  try { if (v == null) sessionStorage.removeItem(PRE + key); else sessionStorage.setItem(PRE + key, JSON.stringify(v)); } catch { /* private browsing: it just isn't kept */ }
}
export function clearDrafts(): void {
  try { for (const k of Object.keys(sessionStorage)) if (k.startsWith(PRE)) sessionStorage.removeItem(k); } catch { /* nothing kept */ }
}
