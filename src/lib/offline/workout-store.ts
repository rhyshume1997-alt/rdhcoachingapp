import type { LoggedSet } from "@/domain/training/types";
import { type OfflineSession, type OutboxKind, type RdhOfflineDB, type SessionPlan } from "./db";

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
    const snapshot = typeof payload === "function" ? payload(next) : payload;
    await db.outbox.add({ opId: uuid(), sessionId, kind, payload: snapshot, createdAt: now(), attempts: 0, lastError: null });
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
  init: Pick<OfflineSession, "ownerKey" | "workoutId" | "prescriptionVersion" | "title" | "sets"> & { plan?: SessionPlan },
): Promise<{ session: OfflineSession; resumed: boolean }> {
  return db.transaction("rw", db.sessions, db.outbox, async () => {
    const existing = await db.sessions.where("status").equals("active").first();
    if (existing) return { session: existing, resumed: true };
    const session: OfflineSession = { id: uuid(), status: "active", startedAt: now(), finishedAt: null, notes: "", rev: 1, updatedAt: now(), ...init };
    await db.sessions.add(session);
    await db.outbox.add({
      opId: uuid(), sessionId: session.id, kind: "session.start",
      payload: { workoutId: session.workoutId, prescriptionVersion: session.prescriptionVersion, startedAt: session.startedAt, plan: session.plan ?? null },
      createdAt: now(), attempts: 0, lastError: null,
    });
    return { session, resumed: false };
  });
}

/** Read the active session without starting one (used to decide whether to show the time check). */
export async function findActiveSession(db: RdhOfflineDB) {
  return db.sessions.where("status").equals("active").first();
}

/**
 * Change the chosen version (time fit) before any set is logged. Once a set is complete the
 * plan is locked, so logged history always matches the version that was trained.
 */
export function replanSession(db: RdhOfflineDB, sessionId: string, plan: SessionPlan | undefined, sets: LoggedSet[]) {
  return mutate(db, sessionId, "session.replan", { plan: plan ?? null }, (s) => {
    if (s.sets.some((x) => x.completedAt)) throw new Error("Sets are already logged, so this session's plan is locked");
    return { ...s, plan, sets };
  });
}

/**
 * Swap the exercise in a slot for the sets still to do (the kit's taken). Logged sets keep the
 * exercise they were done on. Values typed for the old exercise are cleared, because 80kg on a
 * Smith machine means nothing on dumbbells. `toId` null swaps back to the programme exercise.
 */
export function swapExercise(db: RdhOfflineDB, sessionId: string, slotId: string, toId: string | null) {
  return mutate(db, sessionId, "session.swap", { slotId, toId }, (s) => {
    const open = s.sets.filter((x) => x.exerciseId === slotId && !x.completedAt);
    if (open.length === 0) throw new Error("Every set on this one is logged, so there's nothing left to swap");
    const performed = toId && toId !== slotId ? toId : undefined;
    return {
      ...s,
      sets: s.sets.map((x) => {
        if (x.exerciseId !== slotId || x.completedAt) return x;
        const { performedExerciseId: _old, ...rest } = x;
        return { ...rest, loadKg: null, reps: null, ...(performed ? { performedExerciseId: performed } : {}) };
      }),
    };
  });
}

export function setSessionNotes(db: RdhOfflineDB, sessionId: string, notes: string) {
  return mutate(db, sessionId, "session.notes", { notes }, (s) => ({ ...s, notes }));
}

/** Exercise notes persist across sessions on this device and sync to the coach. */
export async function saveExerciseNote(db: RdhOfflineDB, exerciseId: string, text: string) {
  const clean = text.trim().slice(0, 500);
  return db.transaction("rw", db.notes, db.outbox, async () => {
    if (clean) await db.notes.put({ exerciseId, text: clean, updatedAt: now() });
    else await db.notes.delete(exerciseId);
    await db.outbox.add({ opId: uuid(), sessionId: "notes", kind: "note.upsert", payload: { exerciseId, text: clean }, createdAt: now(), attempts: 0, lastError: null });
    return clean;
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
  return changeLoggedSet(db, sessionId, setId, { ...values, completedAt: now() });
}

/** Undo a completion. The set keeps its values, it just becomes incomplete again. */
export function uncompleteSet(db: RdhOfflineDB, sessionId: string, setId: string) {
  return changeLoggedSet(db, sessionId, setId, { completedAt: null });
}

// Read, change and enqueue the same row inside one write transaction.
function changeLoggedSet(db: RdhOfflineDB, id: string, setId: string, patch: Partial<LoggedSet>) {
  const payload = (session: OfflineSession) => session.sets.find(set => set.id === setId)!;
  return mutate(db, id, "set.upsert", payload, session => {
    const index = session.sets.findIndex(set => set.id === setId);
    if (index < 0) throw new Error("Set not found");
    const sets = session.sets.slice();
    sets[index] = { ...sets[index]!, ...patch };
    return { ...session, sets };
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
