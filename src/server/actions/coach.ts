"use server";

import type { FocusInput } from "@/domain/coaching/published-focus";
import { saveAutoMessages } from "../live/auto-messages";
import { saveFocus, setReviewed } from "@/server/live/review";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { redirect } from "next/navigation";
import type { ClientEventId } from "@/domain/coaching/automations";
import type { CoachSetup } from "@/domain/coaching/plans";
import type { ClientImportInput } from "@/domain/coaching/client-import";
import type { ProgrammeBody } from "@/domain/coaching/programme";
import { canEmailSignIn, emailInvite, endClientSessions, makeCodeForClient, makeInvite, requireCoach } from "../auth";
import { appUrl, isLive } from "../env";
import {
  createClient, discardProgrammeDraft, importClients, importExercises, replyToCheckin, saveExercise, saveProgramme, saveSetup, saveTargets, updateClient,
  type ClientStatus, type ExerciseInput, type Targets,
} from "../live/coach";
import { removeClip } from "../live/clips";
import { saveNudge } from "../live/group-nudges";
import type { NudgeSetting } from "@/domain/coaching/group-nudges";
import { addSignups, pendingLogins, saveInviteMessage, removeCall, saveCall, saveProgramme as saveGroupProgramme, setUpShred8 } from "../live/group-programme";
import type { CallInput, ProgrammeInput } from "@/domain/coaching/group-programme";
import { movePhoto, removePhoto } from "../live/brand-photos";
import { removeFile, sendAnnouncement, sendWin, takeDownAnnouncement } from "../live/from-rhys";
import { importRoadmapSheet, saveRoadmap, saveRoadmapPlan } from "../live/roadmap";
import type { ReplyAttach } from "../live/review";
import { deleteSnippet, saveSnippet } from "../live/snippets";
import { addGroupMembers, archiveGroup, createGroup, removeGroupMember, saveGroupWords } from "../live/groups";
import { coachCancelBooking, saveHours, saveTypes, toggleBlock } from "../live/booking";
import { saveContent, setContentLive } from "../live/library";
import { addLabelFood, discardMealDraft, publishMealPlan, saveMealDraft, type LabelFoodInput } from "../live/meals";
import type { ContentItem } from "@/domain/content/library";
import { agreeGoal, archiveGoal, setCardioTarget, setGoal, type GoalInput } from "../live/goals";
import { announcementReach, notifyEvent, saveAutomations } from "../live/reminders";
import { reactToRecord } from "../live/game";

const rhys = async () => {
  if (!isLive()) throw new Error("live mode only");
  const s = await requireCoach();
  return { userId: s.userId, role: "coach" as const };
};
/** Tell the client after the response has gone, so Rhys isn't kept waiting on push services. */
const tell = (who: { userId: string; role: "coach" }, ids: string[] | (() => Promise<string[]>), id: ClientEventId, ref: string, vars: Record<string, string> = {}) =>
  after(async () => {
    try { await notifyEvent(who, Array.isArray(ids) ? ids : await ids(), id, ref, vars); } catch (e) { console.error("notify failed", e instanceof Error ? e.message : e); }
  });
const str = (f: FormData, k: string, max = 200) => String(f.get(k) ?? "").slice(0, max);

export async function createClientAction(_: { error?: string }, f: FormData): Promise<{ error?: string }> {
  const who = await rhys();
  const r = await createClient(who, { name: str(f, "name", 60), email: str(f, "email"), tierId: str(f, "tierId", 40) || null });
  if (!r.ok) return { error: r.error };
  // ticked "Email the invite now": the same invite as the Access panel's button, sent in the same tap.
  // The client page says whether it went (the link itself is never put in the URL).
  let sent = "";
  if (f.get("emailInvite") === "1" && canEmailSignIn()) {
    const e = await emailInvite(who, r.id).catch(() => null);
    sent = e?.ok && e.emailed ? "?invite=emailed" : "?invite=failed";
  }
  revalidatePath("/rhys", "layout");
  redirect(`/rhys/clients/${r.id}${sent}`);
}

export async function updateClientAction(id: string, patch: { name?: string; email?: string; tierId?: string; status?: ClientStatus }) {
  const who = await rhys();
  const r = await updateClient(who, id, patch);
  if (r.ok && patch.status === "archived") await endClientSessions(who, id);
  revalidatePath(`/rhys/clients/${id}`);
  revalidatePath("/rhys", "layout");
  return r;
}

export async function inviteAction(id: string, byEmail = false): Promise<{ link?: string; emailed?: boolean; emailError?: string; error?: string }> {
  const who = await rhys();
  if (byEmail) {
    const r = await emailInvite(who, id);
    revalidatePath(`/rhys/clients/${id}`);
    return r.ok ? { link: `${appUrl()}/invite/${r.token}`, emailed: r.emailed, emailError: r.emailError } : { error: r.error };
  }
  const r = await makeInvite(who, id);
  revalidatePath(`/rhys/clients/${id}`);
  return r.ok ? { link: `${appUrl()}/invite/${r.token}` } : { error: r.error };
}

export async function codeAction(id: string): Promise<{ code?: string; error?: string }> {
  const r = await makeCodeForClient(await rhys(), id);
  return r.ok ? { code: r.code } : { error: r.error };
}

export async function signOutClientAction(id: string): Promise<{ ok: boolean }> {
  await endClientSessions(await rhys(), id);
  return { ok: true };
}

export async function saveProgrammeAction(id: string, body: ProgrammeBody, publish: boolean, note: string) {
  const who = await rhys();
  const r = await saveProgramme(who, id, body, publish, note);
  if (r.ok && publish) tell(who, [id], "plan_changed", `programme:${r.version}`, { what: "programme" });
  revalidatePath(`/rhys/clients/${id}`);
  return r;
}

export async function discardDraftAction(id: string) {
  await discardProgrammeDraft(await rhys(), id);
  revalidatePath(`/rhys/clients/${id}/programme`);
}

export async function saveTargetsAction(id: string, t: Targets, note: string) {
  const r = await saveTargets(await rhys(), id, t, note);
  revalidatePath(`/rhys/clients/${id}`);
  return r;
}

export async function reviewAction(id: string, reviewed: boolean) {
  const who = await rhys();
  if (typeof reviewed !== "boolean" || !await setReviewed(who, id, reviewed)) return false;
  revalidatePath("/rhys", "layout");
  return true;
}

export async function replyAction(checkinId: string, text: string, clientId: string, attach?: ReplyAttach, loom?: string, voice?: Blob, focus?: FocusInput | null) {
  const who = await rhys();
  // the notification stays data-free: what's attached (a Loom video too) is only ever read from the check-in itself
  const r = await replyToCheckin(who, checkinId, text, attach, typeof loom === "string" ? loom.slice(0, 500) : undefined, voice, focus);
  if (r.ok) tell(who, [clientId], "rhys_replied", `checkin:${checkinId}`);
  revalidatePath(`/rhys/clients/${clientId}`);
  revalidatePath("/rhys/check-ins");
  revalidatePath("/rhys", "layout");
  return r;
}

/** Saved replies: add one (no id) or change one's title and words. */
export async function saveSnippetAction(input: { id?: string | null; title: string; body: string }) {
  const r = await saveSnippet(await rhys(), input);
  revalidatePath("/rhys/check-ins");
  revalidatePath("/rhys/set-up");
  return r;
}

export async function deleteSnippetAction(id: string) {
  const r = await deleteSnippet(await rhys(), id);
  revalidatePath("/rhys/check-ins");
  revalidatePath("/rhys/set-up");
  return r;
}

export async function saveSetupAction(next: CoachSetup) {
  const r = await saveSetup(await rhys(), next);
  revalidatePath("/rhys/setup");
  return r;
}

export async function saveExerciseAction(e: ExerciseInput) {
  const r = await saveExercise(await rhys(), e);
  revalidatePath("/rhys/exercises");
  return r;
}

export async function importClientsAction(list: ClientImportInput[]) {
  const r = await importClients(await rhys(), list);
  revalidatePath("/rhys", "layout");
  return r;
}

export async function importExercisesAction(list: ExerciseInput[]) {
  const r = await importExercises(await rhys(), list);
  revalidatePath("/rhys/exercises");
  return r;
}

export async function removeClipAction(exerciseId: string) {
  const r = await removeClip(await rhys(), exerciseId);
  revalidatePath("/rhys/exercises");
  return r;
}

/* ------------------------------ From Rhys ------------------------------ */

export async function sendAnnouncementAction(input: { title: string; body: string; audience: unknown; pinned: boolean; fileId?: string | null }) {
  const who = await rhys();
  const r = await sendAnnouncement(who, input);
  if (r.ok) { revalidatePath("/rhys/updates"); tell(who, () => announcementReach(who, r.id), "from_rhys", `announcement:${r.id}`); }
  return r;
}

export async function takeDownAnnouncementAction(id: string) {
  const r = await takeDownAnnouncement(await rhys(), id);
  revalidatePath("/rhys/updates");
  return r;
}

export async function removeFileAction(id: string) {
  const r = await removeFile(await rhys(), id);
  revalidatePath("/rhys/updates");
  return r;
}

export async function sendWinAction(clientId: string, kind: string, text: string) {
  const who = await rhys();
  const r = await sendWin(who, clientId, kind, text);
  if (r.ok) { revalidatePath(`/rhys/clients/${clientId}`); tell(who, [clientId], "from_rhys", `win:${Date.now()}`); }
  return r;
}

export async function saveRoadmapAction(clientId: string, roadmap: unknown) {
  const who = await rhys();
  const r = await saveRoadmap(who, clientId, roadmap);
  if (r.ok) { revalidatePath(`/rhys/clients/${clientId}/roadmap`); tell(who, [clientId], "plan_changed", "roadmap", { what: "roadmap" }); }
  return r;
}

export async function saveRoadmapPlanAction(clientId: string, plan: unknown) {
  const who = await rhys();
  const r = await saveRoadmapPlan(who, clientId, plan);
  if (r.ok) { revalidatePath(`/rhys/clients/${clientId}/roadmap`); tell(who, [clientId], "plan_changed", "roadmap", { what: "roadmap" }); }
  return r;
}

export async function importRoadmapSheetAction(clientId: string, csv: string) {
  const who = await rhys();
  const r = await importRoadmapSheet(who, clientId, String(csv ?? ""));
  if (r.ok) { revalidatePath(`/rhys/clients/${clientId}/roadmap`); tell(who, [clientId], "plan_changed", "roadmap", { what: "roadmap" }); }
  return r;
}

export async function saveTypesAction(types: unknown) {
  const r = await saveTypes(await rhys(), types);
  revalidatePath("/rhys/bookings");
  return r;
}

export async function saveHoursAction(weekday: number, hours: { from: string; to: string }[]) {
  const r = await saveHours(await rhys(), Number(weekday), hours);
  revalidatePath("/rhys/bookings");
  return r;
}

export async function toggleBlockAction(date: string, from: string | null, to: string | null) {
  const r = await toggleBlock(await rhys(), String(date), from, to);
  revalidatePath("/rhys/bookings");
  return r;
}

export async function cancelBookingAction(id: string) {
  const who = await rhys();
  const r = await coachCancelBooking(who, String(id));
  if (r.note) tell(who, [r.note.clientId], "booking_cancelled", `${id}`, { session: r.note.session, when: r.note.when });
  revalidatePath("/rhys/bookings");
  return { ok: r.ok };
}

export async function agreeGoalAction(id: string, note: string) {
  const who = await rhys();
  const r = await agreeGoal(who, String(id), String(note ?? "").slice(0, 400));
  if (r.ok) tell(who, [r.clientId], "goal_agreed", String(id));
  revalidatePath("/rhys/goals");
  // Today and the rail's counts (a goal can be agreed straight from Today)
  revalidatePath("/rhys", "layout");
  return r.ok ? { ok: true as const } : r;
}

export async function archiveGoalAction(id: string) {
  const r = await archiveGoal(await rhys(), String(id));
  revalidatePath("/rhys/goals");
  return r;
}

export async function setGoalAction(clientId: string, goal: GoalInput & { note?: string | null }) {
  const who = await rhys();
  const r = await setGoal(who, String(clientId), goal ?? {});
  if (r.ok) tell(who, [String(clientId)], "goal_agreed", r.id);
  revalidatePath("/rhys/goals");
  return r.ok ? { ok: true as const } : r;
}

export async function setCardioTargetAction(clientId: string, minutes: number) {
  const r = await setCardioTarget(await rhys(), String(clientId), Number(minutes));
  revalidatePath("/rhys/goals");
  return r;
}

export async function saveContentAction(item: Partial<ContentItem>, publish: boolean) {
  const r = await saveContent(await rhys(), item ?? {}, !!publish);
  revalidatePath("/rhys/library");
  revalidatePath("/app/library");
  return r;
}

export async function setContentLiveAction(id: string, on: boolean) {
  const r = await setContentLive(await rhys(), String(id), !!on);
  revalidatePath("/rhys/library");
  revalidatePath("/app/library");
  return r;
}

export async function saveMealDraftAction(clientId: string, body: unknown) {
  return saveMealDraft(await rhys(), String(clientId), body);
}

export async function discardMealDraftAction(clientId: string) {
  const r = await discardMealDraft(await rhys(), String(clientId));
  revalidatePath(`/rhys/clients/${clientId}/meals`);
  return r;
}

export async function publishMealPlanAction(clientId: string) {
  const who = await rhys();
  const r = await publishMealPlan(who, String(clientId));
  if (r.ok) tell(who, [String(clientId)], "plan_changed", `meals:${Date.now()}`, { what: "meal plan" });
  revalidatePath(`/rhys/clients/${clientId}/meals`);
  revalidatePath("/app/meals");
  return r;
}

export async function addLabelFoodAction(food: LabelFoodInput) {
  const r = await addLabelFood(await rhys(), food ?? {});
  revalidatePath("/rhys/clients");
  return r;
}

export async function saveAutomationsAction(autos: unknown) {
  const r = await saveAutomations(await rhys(), autos);
  revalidatePath("/rhys/automations");
  return r;
}

/** The words for automatic messages, and which ones are on. */
export async function saveAutoMessagesAction(rules: unknown) {
  const r = await saveAutoMessages(await rhys(), rules);
  revalidatePath("/rhys/automations");
  return r;
}

/** Rhys taps Love this or Strong AF on a client's new PR. The client hears from Rhys once, never automatically. */
export async function reactToRecordAction(clientId: string, exerciseId: string, day: string, kind: string) {
  const who = await rhys();
  const r = await reactToRecord(who, { clientId, exerciseId, day, kind });
  if (r.ok && r.fresh) tell(who, [r.clientId], "rhys_reacted", r.ref, { reaction: r.reaction });
  revalidatePath("/rhys");
  return r.ok ? { ok: true as const } : r;
}

/* ---------- group coaching ---------- */

export async function createGroupAction(input: { name: string }) {
  const r = await createGroup(await rhys(), input);
  revalidatePath("/rhys/groups");
  return r;
}

export async function saveGroupWordsAction(id: string, words: { name: string; welcome: string; focus: string }) {
  const r = await saveGroupWords(await rhys(), id, words);
  revalidatePath("/rhys/groups");
  revalidatePath(`/rhys/groups/${id}`);
  return r;
}

export async function addGroupMembersAction(id: string, clientIds: string[]) {
  const r = await addGroupMembers(await rhys(), id, clientIds);
  revalidatePath("/rhys/groups");
  revalidatePath(`/rhys/groups/${id}`);
  return r;
}

export async function removeGroupMemberAction(id: string, clientId: string) {
  const r = await removeGroupMember(await rhys(), id, clientId);
  revalidatePath("/rhys/groups");
  revalidatePath(`/rhys/groups/${id}`);
  return r;
}

export async function archiveGroupAction(id: string) {
  const r = await archiveGroup(await rhys(), id);
  revalidatePath("/rhys/groups");
  return r;
}

export async function removePhotoAction(id: string) {
  const r = await removePhoto(await rhys(), id);
  revalidatePath("/rhys/photos");
  revalidatePath("/app/group");
  return r;
}

export async function movePhotoAction(id: string, slot: string) {
  const r = await movePhoto(await rhys(), id, slot);
  revalidatePath("/rhys/photos");
  revalidatePath("/app/group");
  return r;
}

export async function saveGroupProgrammeAction(groupId: string, p: ProgrammeInput) {
  const r = await saveGroupProgramme(await rhys(), groupId, p);
  revalidatePath(`/rhys/groups/${groupId}`);
  revalidatePath("/app/group");
  return r;
}

export async function setUpShred8Action() {
  const r = await setUpShred8(await rhys());
  revalidatePath("/rhys/groups");
  return r;
}

export async function saveCallAction(groupId: string, callId: string | null, c: CallInput) {
  const r = await saveCall(await rhys(), groupId, callId, c);
  revalidatePath(`/rhys/groups/${groupId}`);
  revalidatePath("/app/group");
  return r;
}

export async function removeCallAction(groupId: string, callId: string) {
  const r = await removeCall(await rhys(), groupId, callId);
  revalidatePath(`/rhys/groups/${groupId}`);
  revalidatePath("/app/group");
  return r;
}

export async function addSignupsAction(groupId: string, people: { name: string; email: string }[], tierId: string | null) {
  const r = await addSignups(await rhys(), groupId, people, tierId);
  revalidatePath(`/rhys/groups/${groupId}`);
  revalidatePath("/rhys/clients");
  return r;
}

export async function saveInviteMessageAction(groupId: string, text: string) {
  const r = await saveInviteMessage(await rhys(), groupId, text);
  revalidatePath(`/rhys/groups/${groupId}`);
  return r;
}

/** One-time links for everyone in the group who hasn't joined yet. Each link replaces that person's earlier one. Nothing is emailed. */
export async function makeGroupLinksAction(groupId: string): Promise<{ links: { id: string; name: string; email: string; link: string }[]; skipped: string[] } | { error: string }> {
  const who = await rhys();
  const pending = await pendingLogins(who, groupId);
  if (pending.length === 0) return { error: "Everyone in this group has already joined." };
  const links: { id: string; name: string; email: string; link: string }[] = [];
  const skipped: string[] = [];
  for (const p of pending) {
    const r = await makeInvite(who, p.id);
    if (r.ok && p.email) links.push({ id: p.id, name: p.name, email: p.email, link: `${appUrl()}/invite/${r.token}` });
    else skipped.push(p.name);
  }
  return { links, skipped };
}

export async function saveNudgeAction(groupId: string, n: NudgeSetting) {
  const r = await saveNudge(await rhys(), groupId, n);
  revalidatePath(`/rhys/groups/${groupId}`);
  return r;
}

export async function focusAction(id:string,note:string,measure:string,target:number|null){
  const saved=await saveFocus(await rhys(),id,note,measure,target);
  if(saved)revalidatePath("/rhys/check-ins");
  return saved;
}
