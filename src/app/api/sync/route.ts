import { after } from "next/server";
import { afterSession } from "@/server/live/auto-messages";
import { getSession } from "@/server/auth";
import { json, sameOrigin } from "@/server/http/guard";
import { applyOp, SyncRefused, type SyncOp, type SyncSession } from "@/server/live/client";

export const dynamic = "force-dynamic";

/**
 * One op from the phone's outbox. 401 and 5xx are retried by the phone; 422 means the server
 * refused it for good (bad data, not yours), and the phone stops retrying that op.
 */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return json({ error: "bad origin" }, 403);
  const s = await getSession();
  if (!s || s.role !== "client" || !s.clientId) return json({ error: "signed out" }, 401);
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > 512_000) return json({ error: "too big" }, 413);
  let body: { op?: SyncOp; session?: SyncSession };
  try {
    const text = await req.text();
    if (text.length > 512_000) return json({ error: "too big" }, 413);
    body = JSON.parse(text);
  } catch {
    return json({ error: "bad json" }, 400);
  }
  if (!body.op || typeof body.op.kind !== "string") return json({ error: "no op" }, 400);
  try {
    const who={userId:s.userId,role:"client" as const,clientId:s.clientId};
    const result = await applyOp(who,body.op,body.session,id=>{
      after(async()=>{try{await afterSession(who,id)}catch{console.error("after-session messages failed")}});
    });
    return json({ ok: true, result });
  } catch (e) {
    if (e instanceof SyncRefused) return json({ error: e.message }, 422);
    const code = (e as { code?: string }).code;
    // constraint and RLS failures are the phone's data, not a passing fault
    if (code === "42501" || code?.startsWith("23") || code === "22P02" || code === "22003") return json({ error: "refused" }, 422);
    console.error("sync failed", code, (e as Error).message);
    return json({ error: "server" }, 500);
  }
}
