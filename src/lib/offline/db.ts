import Dexie, { type Table } from "dexie";
import type { LoggedSet, SetPrescription } from "@/domain/training/types";
import type { FitChange, FitMethod } from "@/domain/training/time-fit";

/**
 * Durable on device workout storage.
 *
 * Every user gets their own IndexedDB database (name includes a non reversible user key),
 * so a shared phone never mixes accounts. Signing out deletes the database after any
 * unsynced operations have been flushed or explicitly discarded by the user.
 */

export interface OfflineSession {
  id: string; // client generated UUID, also the server primary key
  ownerKey: string;
  workoutId: string; // prescription id
  prescriptionVersion: number; // programme version the session answered
  title: string;
  status: "active" | "finished" | "discarded";
  startedAt: string;
  finishedAt: string | null;
  sets: LoggedSet[];
  notes: string;
  /** The version of the workout the client chose (time fit). Absent = as prescribed. */
  plan?: SessionPlan;
  /** Monotonic local revision, bumped on every mutation. */
  rev: number;
  updatedAt: string;
}

/** A client-chosen adaptation of the prescribed workout, recorded so the coach sees it. */
export interface SessionPlan {
  minutes: number | null; // null = full session
  methods: FitMethod[];
  changes: FitChange[];
  estimateSec: number;
  exercises: { id: string; supersetGroup?: string; sets: (SetPrescription & { src: number })[] }[];
}

/** Client notes that belong to an exercise rather than a session (seat height, grip, how it felt). */
export interface ExerciseNote {
  exerciseId: string;
  text: string;
  updatedAt: string;
}

export type CheckinAnswer = string | number | null;

export interface OfflineCheckin {
  id: string;
  formId: string;
  formVersion: number;
  /**
   * The questions exactly as they were when the client opened this check-in. If Rhys
   * publishes new questions mid-week, a half-filled check-in keeps the ones it started with.
   */
  form?: unknown;
  dueOn: string;
  status: "draft" | "submitted";
  answers: Record<string, CheckinAnswer>;
  /** media ids, in display order, per slot ("front", "side", "back", "extra") */
  media: { id: string; slot: string; caption: string }[];
  updatedAt: string;
  submittedAt: string | null;
}

export interface OfflineMedia {
  id: string;
  kind: "progress_photo" | "checkin_image";
  blob: Blob;
  width: number;
  height: number;
  bytes: number;
  createdAt: string;
  uploaded: boolean;
}

export type OutboxKind =
  | "session.start"
  | "session.replan"
  | "session.swap"
  | "set.upsert"
  | "set.delete"
  | "session.notes"
  | "session.finish"
  | "note.upsert"
  | "checkin.submit"
  | "media.upload";

export interface OutboxOp {
  seq?: number; // auto increment, preserves order
  opId: string; // idempotency key sent to the server
  sessionId: string;
  kind: OutboxKind;
  payload: unknown;
  createdAt: string;
  attempts: number;
  lastError: string | null;
}

export class RdhOfflineDB extends Dexie {
  sessions!: Table<OfflineSession, string>;
  outbox!: Table<OutboxOp, number>;
  notes!: Table<ExerciseNote, string>;
  checkins!: Table<OfflineCheckin, string>;
  media!: Table<OfflineMedia, string>;

  constructor(name: string) {
    super(name);
    this.version(1).stores({
      sessions: "id, status, updatedAt",
      outbox: "++seq, &opId, sessionId",
    });
    // v2: exercise notes, check-in drafts and on-device images (additive, no data migration)
    this.version(2).stores({
      sessions: "id, status, updatedAt",
      outbox: "++seq, &opId, sessionId",
      notes: "exerciseId",
      checkins: "id, status, dueOn",
      media: "id, uploaded",
    });
  }
}

export function dbNameFor(ownerKey: string) {
  return `rdh-offline-${ownerKey}`;
}

const cache = new Map<string, RdhOfflineDB>();

export function openOfflineDB(ownerKey: string): RdhOfflineDB {
  const name = dbNameFor(ownerKey);
  let db = cache.get(name);
  if (!db) {
    db = new RdhOfflineDB(name);
    cache.set(name, db);
  }
  return db;
}

/** Remove all local data for an account. Call only after the outbox is empty or the user accepts loss. */
export async function destroyOfflineDB(ownerKey: string) {
  const name = dbNameFor(ownerKey);
  const db = cache.get(name);
  if (db) {
    db.close();
    cache.delete(name);
  }
  await Dexie.delete(name);
}
