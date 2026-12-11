import { getSession } from "@/server/auth";
import { isLive, londonDate } from "@/server/env";
import { json } from "@/server/http/guard";
import { EXPORT_TABLES, exportCsv, type ExportTable } from "@/server/live/insights";

export const dynamic = "force-dynamic";

/** Numbers as a spreadsheet: ?table=clients|churn|cohorts. Rhys only; RLS is applied again underneath. */
export async function GET(req: Request) {
  if (!isLive()) return new Response("Not found", { status: 404 });
  const s = await getSession();
  if (!s) return json({ error: "signed out" }, 401);
  if (s.role !== "coach") return json({ error: "not allowed" }, 403);
  const table = new URL(req.url).searchParams.get("table") as ExportTable;
  if (!EXPORT_TABLES.includes(table)) return json({ error: "pick clients, churn or cohorts" }, 400);
  const csv = await exportCsv({ userId: s.userId, role: "coach" }, table);
  return new Response(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="rdh-${table}-${londonDate()}.csv"`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
