/**
 * Group coaching. Rhys makes a group, adds a bundle of his clients to it at once, and writes a
 * welcome and a weekly focus. Plain rules only, so they're tested without a database.
 */

export const MAX_GROUPS = 30;
export const MAX_GROUP_MEMBERS = 500;
export const GROUP_NAME_MAX = 60;
export const GROUP_WELCOME_MAX = 2000;
export const GROUP_FOCUS_MAX = 1000;

export interface GroupWords { name: string; welcome: string; focus: string }

export function groupProblem(g: GroupWords): string | null {
  if (!g.name.trim()) return "Give the group a name.";
  if (g.name.trim().length > GROUP_NAME_MAX) return `Keep the name under ${GROUP_NAME_MAX} characters.`;
  if (g.welcome.trim().length > GROUP_WELCOME_MAX) return "The welcome's a bit long. Keep it under 2,000 characters.";
  if (g.focus.trim().length > GROUP_FOCUS_MAX) return "The focus is a bit long. Keep it under 1,000 characters.";
  return null;
}

export interface BulkAdd { add: string[]; already: string[]; tooMany: boolean }

/**
 * Who a bulk add would put in: the picked people not already members (each once, in the order
 * picked). `already` are the ones who are in the group, so the screen can say so before it saves.
 */
export function planBulkAdd(current: readonly string[], picked: readonly string[]): BulkAdd {
  const have = new Set(current);
  const seen = new Set<string>();
  const add: string[] = [], already: string[] = [];
  for (const id of picked) {
    if (seen.has(id)) continue;
    seen.add(id);
    (have.has(id) ? already : add).push(id);
  }
  return { add, already, tooMany: current.length + add.length > MAX_GROUP_MEMBERS };
}
