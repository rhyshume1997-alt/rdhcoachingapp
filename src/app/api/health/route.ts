import { pool } from "@/server/db";

export const dynamic = "force-dynamic";

/** For Docker's healthcheck and the uptime check. Says nothing about anyone. */
export async function GET() {
  if (process.env.RDH_MODE !== "live") return Response.json({ ok: true, mode: "demo" });
  try {
    await pool().query("select 1");
    return Response.json({ ok: true, mode: "live" }, { headers: { "cache-control": "no-store" } });
  } catch {
    return Response.json({ ok: false }, { status: 503 });
  }
}
