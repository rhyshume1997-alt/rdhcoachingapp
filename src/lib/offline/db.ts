import Dexie, { type Table } from "dexie";
import type { LoggedSet } from "@/domain/training/types";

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
  /** Monotonic local revision, bumped on every mutation. */
  rev: number;
  updatedAt: string;
}

export type OutboxKind = "session.start" | "set.upsert" | "set.delete" | "session.notes" | "session.finish";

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

  constructor(name: string) {
    super(name);
    this.version(1).stores({
      sessions: "id, status, updatedAt",
      outbox: "++seq, &opId, sessionId",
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
