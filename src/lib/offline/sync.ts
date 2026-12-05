import type { OutboxOp, RdhOfflineDB } from "./db";

/**
 * Outbox sync engine.
 *
 * Guarantees:
 * - At least once delivery in order per device. The server dedupes on opId (idempotency key),
 *   so a retried request after a dropped response never creates a duplicate set.
 * - An op is only removed after the server acknowledges it.
 * - A permanent rejection (4xx other than 408/429) is parked with its error instead of being
 *   retried forever or silently dropped. The client sees "1 set needs attention".
 *
 * The transport is injected so tests, the prototype and a future native shell can supply their own.
 */

export type SyncResult =
  | { ok: true }
  | { ok: false; retryable: boolean; error: string };

export interface SyncTransport {
  send(op: OutboxOp): Promise<SyncResult>;
}

export interface FlushReport {
  sent: number;
  parked: number;
  remaining: number;
  stoppedOnError: string | null;
}

export const MAX_ATTEMPTS = 8;

export async function flushOutbox(db: RdhOfflineDB, transport: SyncTransport, batchLimit = 50): Promise<FlushReport> {
  const ops = await db.outbox.orderBy("seq").limit(batchLimit).toArray();
  let sent = 0;
  let parked = 0;
  for (const op of ops) {
    if (op.attempts >= MAX_ATTEMPTS && op.lastError?.startsWith("parked:")) {
      parked++;
      continue;
    }
    let res: SyncResult;
    try {
      res = await transport.send(op);
    } catch (e) {
      res = { ok: false, retryable: true, error: e instanceof Error ? e.message : String(e) };
    }
    if (res.ok) {
      await db.outbox.delete(op.seq as number);
      sent++;
      continue;
    }
    if (!res.retryable) {
      await db.outbox.update(op.seq as number, { attempts: MAX_ATTEMPTS, lastError: `parked:${res.error}` });
      parked++;
      continue;
    }
    await db.outbox.update(op.seq as number, { attempts: op.attempts + 1, lastError: res.error });
    // stop on a retryable failure to keep ordering; the next flush resumes from here
    return { sent, parked, remaining: await db.outbox.count(), stoppedOnError: res.error };
  }
  return { sent, parked, remaining: await db.outbox.count(), stoppedOnError: null };
}

/** Exponential backoff with jitter for the scheduler, capped at 2 minutes. */
export function backoffMs(attempt: number, random = Math.random): number {
  const base = Math.min(120_000, 1000 * 2 ** attempt);
  return Math.round(base / 2 + random() * (base / 2));
}
