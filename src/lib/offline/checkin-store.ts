import type { CheckinAnswer, OfflineCheckin, RdhOfflineDB } from "./db";
import { uuid } from "./workout-store";

/**
 * Check-in drafts and images live on the device until submitted, so a client can fill one in
 * over a few days, offline, without losing anything. Submitting writes the final answers and
 * one outbox op per image plus the check-in itself, in one transaction.
 */

const now = () => new Date().toISOString();

export async function getOrCreateDraft(db: RdhOfflineDB, init: { formId: string; formVersion: number; form?: unknown; dueOn: string; prefill?: Record<string, CheckinAnswer> }) {
  return db.transaction("rw", db.checkins, async () => {
    const existing = await db.checkins.where("dueOn").equals(init.dueOn).first();
    if (existing) return existing;
    const c: OfflineCheckin = { id: uuid(), formId: init.formId, formVersion: init.formVersion, form: init.form, dueOn: init.dueOn, status: "draft", answers: { ...(init.prefill ?? {}) }, media: [], updatedAt: now(), submittedAt: null };
    await db.checkins.add(c);
    return c;
  });
}

export async function saveDraft(db: RdhOfflineDB, id: string, patch: Partial<Pick<OfflineCheckin, "answers" | "media">>) {
  return db.transaction("rw", db.checkins, async () => {
    const c = await db.checkins.get(id);
    if (!c) throw new Error("Check-in not found on this device");
    if (c.status !== "draft") throw new Error("This check-in has already been sent");
    const next = { ...c, ...patch, updatedAt: now() };
    await db.checkins.put(next);
    return next;
  });
}

export async function addImage(db: RdhOfflineDB, img: { blob: Blob; width: number; height: number }, kind: "progress_photo" | "checkin_image") {
  const id = uuid();
  await db.media.add({ id, kind, blob: img.blob, width: img.width, height: img.height, bytes: img.blob.size, createdAt: now(), uploaded: false });
  return id;
}

export async function removeImage(db: RdhOfflineDB, id: string) {
  await db.media.delete(id);
}

export function missingRequired(c: OfflineCheckin, required: string[]): string[] {
  return required.filter((k) => {
    const v = c.answers[k];
    return v == null || (typeof v === "string" && v.trim() === "");
  });
}

export async function submitCheckin(db: RdhOfflineDB, id: string, required: string[]) {
  return db.transaction("rw", db.checkins, db.outbox, db.media, async () => {
    const c = await db.checkins.get(id);
    if (!c) throw new Error("Check-in not found on this device");
    if (c.status === "submitted") return c; // idempotent: a double tap sends once
    const missing = missingRequired(c, required);
    if (missing.length) throw new Error(`Missing answers: ${missing.join(", ")}`);
    for (const m of c.media) {
      const blob = await db.media.get(m.id);
      if (!blob) throw new Error("An image is missing from this device. Remove it and add it again.");
      await db.outbox.add({ opId: uuid(), sessionId: `checkin:${c.id}`, kind: "media.upload", payload: { mediaId: m.id, checkinId: c.id, slot: m.slot }, createdAt: now(), attempts: 0, lastError: null });
    }
    const done: OfflineCheckin = { ...c, status: "submitted", submittedAt: now(), updatedAt: now() };
    await db.checkins.put(done);
    // the questions this phone showed, so the server records what was really asked
    const form = c.form as { sections?: { questions?: { id: string }[] }[] } | undefined;
    const asked = form?.sections ? form.sections.flatMap((s) => (s.questions ?? []).map((q) => q.id)) : undefined;
    await db.outbox.add({ opId: uuid(), sessionId: `checkin:${c.id}`, kind: "checkin.submit", payload: { id: c.id, formId: c.formId, formVersion: c.formVersion, dueOn: c.dueOn, answers: c.answers, media: c.media, ...(asked ? { asked } : {}) }, createdAt: now(), attempts: 0, lastError: null });
    return done;
  });
}
