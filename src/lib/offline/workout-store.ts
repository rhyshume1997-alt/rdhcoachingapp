import type { LoggedSet } from "@/domain/training/types";
import { type OfflineSession, type OutboxKind, type RdhOfflineDB } from "./db";

/**
 * Workout mutations. Each one writes the new session snapshot AND an outbox operation in a
 * single IndexedDB transaction, so the UI never shows a set that is not also queued to sync.
 */

export const uuid = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
        const r = (Math.random() * 16) | 0;
        return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
      });

const now = () => new Date().toISOString();

async function mutate(
  db: RdhOfflineDB,
  sessionId: string,
  kind: OutboxKind,
  payload: unknown,
  fn: (s: OfflineSession) => OfflineSession,
): Promise<OfflineSession> {
  return db.transaction("rw", db.sessions, db.outbox, async () => {
    const current = await db.sessions.get(sessionId);
    if (!current) throw new Error(`Session ${sessionId} not found on this device`);
    if (current.status !== "active" && kind !== "session.notes") {
      throw new Error("This session is already finished");
    }
    const next = { ...fn(current), rev: current.rev + 1, updatedAt: now() };
    await db.sessions.put(next);
    await db.outbox.add({ opId: uuid(), sessionId, kind, payload, createdAt: now(), attempts: 0, lastError: null });
    return next;
  });
}

export async function startSession(
  db: RdhOfflineDB,
  init: Pick<OfflineSession, "ownerKey" | "workoutId" | "prescriptionVersion" | "title" | "sets">,
): Promise<OfflineSession> {
  const session: OfflineSession = {
    id: uuid(),
    status: "active",
    startedAt: now(),
    finishedAt: null,
    notes: "",
    rev: 1,
    updatedAt: now(),
    ...init,
  };
  await db.transaction("rw", db.sessions, db.outbox, async () => {
    await db.sessions.add(session);
    await db.outbox.add({
      opId: uuid(),
      sessionId: session.id,
      kind: "session.start",
      payload: { workoutId: session.workoutId, prescriptionVersion: session.prescriptionVersion, startedAt: session.startedAt },
      createdAt: now(),
      attempts: 0,
      lastError: null,
    });
  });
  return session;
}

/** The active session on this device, if any (most recently touched). Used to resume after a refresh or crash. */
export async function activeSession(db: RdhOfflineDB): Promise<OfflineSession | undefined> {
  const all = await db.sessions.where("status").equals("active").toArray();
  return all.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1))[0];
}

/**
 * Resume the active session or start one, atomically. Two concurrent callers (a double mount,
 * two tabs) serialise on the IndexedDB transaction and both receive the same session.
 */
export async function resumeOrStartSession(
  db: RdhOfflineDB,
  init: Pick<OfflineSession, "ownerKey" | "workoutId" | "prescriptionVersion" | "title" | "sets">,
): Promise<{ session: OfflineSession; resumed: boolean }> {
  return db.transaction("rw", db.sessions, db.outbox, async () => {
    const existing = await db.sessions.where("status").equals("active").first();
    if (existing) return { session: existing, resumed: true };
    const session: OfflineSession = { id: uuid(), status: "active", startedAt: now(), finishedAt: null, notes: "", rev: 1, updatedAt: now(), ...init };
    await db.sessions.add(session);
    await db.outbox.add({
      opId: uuid(), sessionId: session.id, kind: "session.start",
      payload: { workoutId: session.workoutId, prescriptionVersion: session.prescriptionVersion, startedAt: session.startedAt },
      createdAt: now(), attempts: 0, lastError: null,
    });
    return { session, resumed: false };
  });
}

export function upsertSet(db: RdhOfflineDB, sessionId: string, set: LoggedSet) {
  return mutate(db, sessionId, "set.upsert", set, (s) => {
    const idx = s.sets.findIndex((x) => x.id === set.id);
    const sets = [...s.sets];
    if (idx >= 0) sets[idx] = set;
    else sets.push(set);
    return { ...s, sets };
  });
}

/** Mark a set complete with the given values (single tap path uses the prefilled values). */
export function completeSet(
  db: RdhOfflineDB,
  sessionId: string,
  setId: string,
  values: { loadKg: number | null; reps: number | null; rir?: number | null },
) {
  return db.sessions.get(sessionId).then((s) => {
    const existing = s?.sets.find((x) => x.id === setId);
    if (!existing) throw new Error("Set not found");
    return upsertSet(db, sessionId, { ...existing, ...values, completedAt: now() });
  });
}

/** Undo a completion. The set keeps its values, it just becomes incomplete again. */
export function uncompleteSet(db: RdhOfflineDB, sessionId: string, setId: string) {
  return db.sessions.get(sessionId).then((s) => {
    const existing = s?.sets.find((x) => x.id === setId);
    if (!existing) throw new Error("Set not found");
    return upsertSet(db, sessionId, { ...existing, completedAt: null });
  });
}

export function finishSession(db: RdhOfflineDB, sessionId: string) {
  return mutate(db, sessionId, "session.finish", { finishedAt: now() }, (s) => ({
    ...s,
    status: "finished",
    finishedAt: now(),
  }));
}

export async function pendingOps(db: RdhOfflineDB) {
  return db.outbox.count();
}
