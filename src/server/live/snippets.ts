import "server-only";
import { all, asUser, one, type Who } from "../db";
import { isUuid, uuid } from "../crypto";
import { snippetProblem, MAX_SNIPPETS, type Snippet } from "@/domain/coaching/review";

/**
 * Rhys's saved replies. Coach-only rows (RLS: is_my_coach_row), so a client never reads one and
 * another coach never reads Rhys's.
 */

export async function listSnippets(coach: Who): Promise<Snippet[]> {
  if (coach.role !== "coach") return [];
  return asUser(coach, (c) => all<Snippet>(c, "select id, title, body from coach_snippet where coach_id = $1 order by sort, created_at, id", [coach.userId]));
}

/** Adds a saved reply, or changes the title and words of one Rhys already has. */
export async function saveSnippet(coach: Who, input: { id?: string | null; title: string; body: string }): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  if (coach.role !== "coach") return { ok: false, error: "Only Rhys can do that." };
  const title = String(input.title ?? "").trim(), body = String(input.body ?? "").trim();
  const problem = snippetProblem(title, body);
  if (problem) return { ok: false, error: problem };
  return asUser(coach, async (c) => {
    if (input.id) {
      if (!isUuid(input.id)) return { ok: false as const, error: "That saved reply's gone." };
      const r = await c.query("update coach_snippet set title = $2, body = $3 where id = $1 and coach_id = $4", [input.id, title, body, coach.userId]);
      return r.rowCount ? { ok: true as const, id: input.id } : { ok: false as const, error: "That saved reply's gone." };
    }
    const n = await one<{ n: number; next: number }>(c, "select count(*)::int n, coalesce(max(sort), -1)::int + 1 next from coach_snippet where coach_id = $1", [coach.userId]);
    if ((n?.n ?? 0) >= MAX_SNIPPETS) return { ok: false as const, error: `You've got ${MAX_SNIPPETS} saved replies. Delete one first.` };
    const id = uuid();
    await c.query("insert into coach_snippet (id, coach_id, title, body, sort) values ($1, $2, $3, $4, $5)", [id, coach.userId, title, body, n?.next ?? 0]);
    return { ok: true as const, id };
  });
}

export async function deleteSnippet(coach: Who, id: string): Promise<{ ok: boolean }> {
  if (coach.role !== "coach" || !isUuid(id)) return { ok: false };
  const r = await asUser(coach, (c) => c.query("delete from coach_snippet where id = $1 and coach_id = $2", [id, coach.userId]));
  return { ok: (r.rowCount ?? 0) > 0 };
}
