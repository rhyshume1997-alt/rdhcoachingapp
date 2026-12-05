import type { OutboxOp, RdhOfflineDB } from "./db";
import type { SyncResult, SyncTransport } from "./sync";

/**
 * Sends outbox ops to the live server. Session and set ops carry the session as it is on the
 * phone now (with its revision), so the server always ends up with the newest copy whatever
 * order things arrive in. Photos go up as multipart before the check-in that uses them.
 */
const retryable = (status: number) => status === 401 || status === 408 || status === 429 || status >= 500;

async function result(res: Response): Promise<SyncResult> {
  if (res.ok) return { ok: true };
  let error = `HTTP ${res.status}`;
  try { error = ((await res.json()) as { error?: string }).error ?? error; } catch { /* not json */ }
  return { ok: false, retryable: retryable(res.status), error };
}

export function liveTransport(db: RdhOfflineDB, base = ""): SyncTransport {
  return {
    async send(op: OutboxOp): Promise<SyncResult> {
      if (op.kind === "media.upload") {
        const p = op.payload as { mediaId: string; slot: string };
        const m = await db.media.get(p.mediaId);
        if (!m) return { ok: true }; // removed from the draft before it went
        if (m.uploaded) return { ok: true };
        const form = new FormData();
        form.set("mediaId", p.mediaId);
        form.set("slot", p.slot ?? "");
        form.set("file", m.blob, "photo");
        const res = await fetch(`${base}/api/media`, { method: "POST", body: form, credentials: "same-origin" });
        const r = await result(res);
        if (r.ok) await db.media.update(p.mediaId, { uploaded: true });
        return r;
      }
      let session: unknown;
      if (op.kind.startsWith("session.") || op.kind.startsWith("set.")) {
        const s = await db.sessions.get(op.sessionId);
        if (!s) return { ok: true }; // discarded on this phone before it was sent
        const { ownerKey: _o, updatedAt: _u, ...rest } = s;
        session = rest;
      }
      const res = await fetch(`${base}/api/sync`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ op: { opId: op.opId, kind: op.kind, sessionId: op.sessionId, payload: op.payload }, session }),
      });
      return result(res);
    },
  };
}
