"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import type { ProgrammeBody } from "@/domain/coaching/programme";
import type { ApplyMode, TargetBody, TemplateKind } from "@/domain/coaching/templates";
import type { VolumeRanges } from "@/domain/training/muscle-sets";
import { requireCoach } from "../auth";
import { isLive } from "../env";
import { uuid } from "../crypto";
import { notifyEvent } from "../live/reminders";
import {
  applyTemplate, createTemplate, discardTargetDraft, discardTemplateDraft, duplicateTemplate, publishTargetDraft, saveClientAsTemplate,
  saveProgrammeTemplate, saveTargetTemplate, saveTemplateMeta, setTemplateArchived, startFromTemplate,
} from "../live/templates";
import { saveRanges } from "../live/volume";

const rhys = async () => {
  if (!isLive()) throw new Error("live mode only");
  const s = await requireCoach();
  return { userId: s.userId, role: "coach" as const };
};
const page = (kind: TemplateKind, id: string) => `/rhys/templates/${kind === "programme" ? "programme" : "food"}/${id}`;

export async function createTemplateAction(kind: TemplateKind, name: string) {
  const r = await createTemplate(await rhys(), kind, { name: String(name ?? "").slice(0, 200) });
  revalidatePath("/rhys/templates");
  return r;
}

export async function saveTemplateMetaAction(kind: TemplateKind, id: string, name: string, note: string) {
  const r = await saveTemplateMeta(await rhys(), kind, String(id), { name: String(name ?? "").slice(0, 200), note: String(note ?? "").slice(0, 1000) });
  revalidatePath("/rhys/templates", "layout");
  return r;
}

export async function saveProgrammeTemplateAction(id: string, body: ProgrammeBody, asVersion: boolean) {
  const r = await saveProgrammeTemplate(await rhys(), String(id), body, !!asVersion);
  revalidatePath("/rhys/templates", "layout");
  return r;
}

export async function discardTemplateDraftAction(id: string) {
  const r = await discardTemplateDraft(await rhys(), String(id));
  revalidatePath("/rhys/templates", "layout");
  return r;
}

export async function saveTargetTemplateAction(id: string, body: TargetBody) {
  const r = await saveTargetTemplate(await rhys(), String(id), body);
  revalidatePath("/rhys/templates", "layout");
  return r;
}

export async function duplicateTemplateAction(kind: TemplateKind, id: string) {
  const r = await duplicateTemplate(await rhys(), kind, String(id));
  revalidatePath("/rhys/templates", "layout");
  return r.ok ? { ...r, href: page(kind, r.id) } : r;
}

export async function archiveTemplateAction(kind: TemplateKind, id: string, archived: boolean) {
  const r = await setTemplateArchived(await rhys(), kind, String(id), !!archived);
  revalidatePath("/rhys/templates", "layout");
  return r;
}

/**
 * Applies a template to the clients Rhys ticked. Clients only hear about it when a programme is
 * published, with the same "plan changed" note as any new programme. Drafts and food targets send nothing.
 */
export async function applyTemplateAction(kind: TemplateKind, id: string, version: number, clientIds: string[], mode: ApplyMode, expect: Record<string, string>) {
  const who = await rhys();
  const r = await applyTemplate(who, { kind, templateId: String(id), version: Number(version), clientIds: Array.isArray(clientIds) ? clientIds.map(String) : [], mode, expect: expect ?? {} });
  if (r.ok && kind === "programme" && r.published.length) {
    const ref = `programme:template:${uuid()}`;
    after(async () => {
      try { await notifyEvent(who, r.published, "plan_changed", ref, { what: "programme" }); } catch (e) { console.error("notify failed", e instanceof Error ? e.message : e); }
    });
  }
  revalidatePath("/rhys", "layout");
  return r;
}

export async function startFromTemplateAction(clientId: string, templateId: string) {
  const r = await startFromTemplate(await rhys(), String(clientId), String(templateId));
  revalidatePath(`/rhys/clients/${clientId}`, "layout");
  return r;
}

export async function saveClientAsTemplateAction(clientId: string, name: string) {
  const r = await saveClientAsTemplate(await rhys(), String(clientId), String(name ?? "").slice(0, 200));
  revalidatePath("/rhys/templates");
  return r.ok ? { ...r, href: page("programme", r.id) } : r;
}

export async function publishTargetDraftAction(clientId: string) {
  const r = await publishTargetDraft(await rhys(), String(clientId));
  revalidatePath(`/rhys/clients/${clientId}`);
  return r;
}

export async function discardTargetDraftAction(clientId: string) {
  const r = await discardTargetDraft(await rhys(), String(clientId));
  revalidatePath(`/rhys/clients/${clientId}`);
  return r;
}

export async function saveRangesAction(next: VolumeRanges) {
  const r = await saveRanges(await rhys(), next);
  revalidatePath("/rhys", "layout");
  return r;
}
