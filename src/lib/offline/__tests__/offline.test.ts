import "fake-indexeddb/auto";
import { describe, expect, it, beforeEach } from "vitest";
import { openOfflineDB, destroyOfflineDB, RdhOfflineDB } from "../db";
import { activeSession, completeSet, finishSession, resumeOrStartSession, startSession, uncompleteSet, upsertSet } from "../workout-store";
import { flushOutbox, type SyncTransport } from "../sync";
import type { LoggedSet } from "@/domain/training/types";

const owner = "test-owner";
const blank = (i: number): LoggedSet => ({ id: `set-${i}`, exerciseId: "bench", setIndex: i, type: "straight", loadKg: 100, reps: 5, completedAt: null });

/** A fake server that applies ops idempotently by opId, like the real endpoint will. */
function fakeServer() {
  const seen = new Set<string>();
  const sets = new Map<string, LoggedSet>();
  let dropNextResponse = false;
  let offline = false;
  const t: SyncTransport & { seen: Set<string>; sets: Map<string, LoggedSet>; dropOnce(): void; setOffline(v: boolean): void } = {
    seen, sets,
    dropOnce() { dropNextResponse = true; },
    setOffline(v) { offline = v; },
    async send(op) {
      if (offline) return { ok: false, retryable: true, error: "offline" };
      if (!seen.has(op.opId)) {
        seen.add(op.opId);
        if (op.kind === "set.upsert") { const s = op.payload as LoggedSet; sets.set(s.id, s); }
      }
      if (dropNextResponse) { dropNextResponse = false; throw new Error("network dropped response"); }
      return { ok: true };
    },
  };
  return t;
}

let db: RdhOfflineDB;
beforeEach(async () => {
  await destroyOfflineDB(owner);
  db = openOfflineDB(owner);
});

describe("offline workout persistence", () => {
  it("survives a reload: a fresh DB handle sees the active session and its sets", async () => {
    const s = await startSession(db, { ownerKey: owner, workoutId: "w1", prescriptionVersion: 3, title: "Push", sets: [blank(1), blank(2)] });
    await completeSet(db, s.id, "set-1", { loadKg: 102.5, reps: 6 });
    db.close();
    const reopened = new RdhOfflineDB(`rdh-offline-${owner}`);
    const active = await activeSession(reopened);
    expect(active?.id).toBe(s.id);
    expect(active?.sets.find((x) => x.id === "set-1")?.completedAt).toBeTruthy();
    expect(active?.prescriptionVersion).toBe(3);
    reopened.close();
  });

  it("writes an outbox op in the same transaction as every mutation", async () => {
    const s = await startSession(db, { ownerKey: owner, workoutId: "w1", prescriptionVersion: 1, title: "Push", sets: [blank(1)] });
    await completeSet(db, s.id, "set-1", { loadKg: 100, reps: 5 });
    await uncompleteSet(db, s.id, "set-1");
    expect(await db.outbox.count()).toBe(3);
  });

  it("concurrent resume-or-start calls (double mount, two tabs) yield one session", async () => {
    const init = { ownerKey: owner, workoutId: "w1", prescriptionVersion: 1, title: "Push", sets: [blank(1)] };
    const [a, b] = await Promise.all([resumeOrStartSession(db, init), resumeOrStartSession(db, init)]);
    expect(a.session.id).toBe(b.session.id);
    expect(await db.sessions.count()).toBe(1);
    expect([a.resumed, b.resumed].sort()).toEqual([false, true]);
  });

  it("rejects edits to a finished session", async () => {
    const s = await startSession(db, { ownerKey: owner, workoutId: "w1", prescriptionVersion: 1, title: "Push", sets: [blank(1)] });
    await finishSession(db, s.id);
    await expect(upsertSet(db, s.id, blank(9))).rejects.toThrow(/finished/);
  });

  it("isolates accounts in separate databases and clears on sign out", async () => {
    await startSession(db, { ownerKey: owner, workoutId: "w1", prescriptionVersion: 1, title: "Push", sets: [] });
    const other = openOfflineDB("someone-else");
    expect(await activeSession(other)).toBeUndefined();
    await destroyOfflineDB("someone-else");
    await destroyOfflineDB(owner);
    expect(await activeSession(openOfflineDB(owner))).toBeUndefined();
  });
});

describe("sync engine", () => {
  it("keeps ops while offline, delivers in order when back online", async () => {
    const server = fakeServer();
    const s = await startSession(db, { ownerKey: owner, workoutId: "w1", prescriptionVersion: 1, title: "Push", sets: [blank(1), blank(2)] });
    await completeSet(db, s.id, "set-1", { loadKg: 100, reps: 5 });
    server.setOffline(true);
    const r1 = await flushOutbox(db, server);
    expect(r1.sent).toBe(0);
    expect(r1.remaining).toBe(2);
    server.setOffline(false);
    const r2 = await flushOutbox(db, server);
    expect(r2.remaining).toBe(0);
    expect(server.sets.get("set-1")?.completedAt).toBeTruthy();
  });

  it("does not duplicate when a response is lost and the op is retried", async () => {
    const server = fakeServer();
    const s = await startSession(db, { ownerKey: owner, workoutId: "w1", prescriptionVersion: 1, title: "Push", sets: [blank(1)] });
    await flushOutbox(db, server); // session.start delivered
    await completeSet(db, s.id, "set-1", { loadKg: 100, reps: 5 });
    server.dropOnce(); // server applies the set, but the response never arrives
    const r = await flushOutbox(db, server);
    expect(r.stoppedOnError).toMatch(/dropped/);
    expect(await db.outbox.count()).toBe(1);
    await flushOutbox(db, server);
    expect(await db.outbox.count()).toBe(0);
    expect(server.seen.size).toBe(2);
    expect(server.sets.size).toBe(1);
  });

  it("parks permanently rejected ops instead of dropping them", async () => {
    const s = await startSession(db, { ownerKey: owner, workoutId: "w1", prescriptionVersion: 1, title: "Push", sets: [] });
    const r = await flushOutbox(db, { send: async () => ({ ok: false, retryable: false, error: "validation" }) });
    expect(r.parked).toBe(1);
    const op = await db.outbox.where("sessionId").equals(s.id).first();
    expect(op?.lastError).toBe("parked:validation");
  });
});
