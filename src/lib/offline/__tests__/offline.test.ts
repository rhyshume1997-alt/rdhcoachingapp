import "fake-indexeddb/auto";
import { describe, expect, it, beforeEach } from "vitest";
import { openOfflineDB, destroyOfflineDB, RdhOfflineDB } from "../db";
import { activeSession, completeSet, finishSession, replanSession, resumeOrStartSession, saveExerciseNote, startSession, uncompleteSet, upsertSet } from "../workout-store";
import { addImage, getOrCreateDraft, saveDraft, submitCheckin } from "../checkin-store";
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

describe("time fit plan, notes and check-ins on device", () => {
  const init = { ownerKey: owner, workoutId: "w1", prescriptionVersion: 1, title: "Push", sets: [blank(0), blank(1)] };

  it("stores the chosen plan with the session and queues it for the coach", async () => {
    const plan = { minutes: 35, methods: ["superset" as const], changes: [], estimateSec: 2000, exercises: [] };
    const { session } = await resumeOrStartSession(db, { ...init, plan });
    expect((await db.sessions.get(session.id))!.plan!.minutes).toBe(35);
    const op = (await db.outbox.toArray()).find((o) => o.kind === "session.start")!;
    expect((op.payload as { plan: { minutes: number } }).plan.minutes).toBe(35);
  });

  it("allows a replan before any set is logged and locks it after", async () => {
    const { session } = await resumeOrStartSession(db, init);
    const re = await replanSession(db, session.id, undefined, [blank(0)]);
    expect(re.sets).toHaveLength(1);
    await completeSet(db, session.id, "set-0", { loadKg: 100, reps: 5 });
    await expect(replanSession(db, session.id, undefined, [blank(0), blank(1)])).rejects.toThrow(/locked/);
  });

  it("exercise notes persist across sessions and an empty note deletes", async () => {
    await saveExerciseNote(db, "bench", "  Seat 4, pin 3  ");
    expect((await db.notes.get("bench"))!.text).toBe("Seat 4, pin 3");
    await saveExerciseNote(db, "bench", "");
    expect(await db.notes.get("bench")).toBeUndefined();
    expect(await db.outbox.where("sessionId").equals("notes").count()).toBe(2);
  });

  it("check-in drafts survive, required answers are enforced, and submit is idempotent", async () => {
    const c = await getOrCreateDraft(db, { formId: "weekly", formVersion: 3, dueOn: "2026-12-06", prefill: { weight: 82.1 } });
    const again = await getOrCreateDraft(db, { formId: "weekly", formVersion: 3, dueOn: "2026-12-06" });
    expect(again.id).toBe(c.id);
    const img = await addImage(db, { blob: new Blob(["x"]), width: 10, height: 10 }, "progress_photo");
    await saveDraft(db, c.id, { answers: { weight: 82.1, energy: 7 }, media: [{ id: img, slot: "front", caption: "" }] });
    await expect(submitCheckin(db, c.id, ["energy", "win"])).rejects.toThrow(/win/);
    await saveDraft(db, c.id, { answers: { weight: 82.1, energy: 7, win: "Hit 80 for 8" } });
    const sent = await submitCheckin(db, c.id, ["energy", "win"]);
    expect(sent.status).toBe("submitted");
    await submitCheckin(db, c.id, ["energy", "win"]);
    const ops = await db.outbox.where("sessionId").equals(`checkin:${c.id}`).toArray();
    expect(ops.map((o) => o.kind).sort()).toEqual(["checkin.submit", "media.upload"]);
    await expect(saveDraft(db, c.id, { answers: {} })).rejects.toThrow(/already been sent/);
  });
});
