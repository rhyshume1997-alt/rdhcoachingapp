"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import QRCode from "qrcode";
import { passkeyRegisterOptions, passkeyRegisterVerify, passkeySignIn, passkeySignInOptions, removePasskey } from "../auth";
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from "@simplewebauthn/server";
import { acceptInvite, coachSignIn, makeDeviceCode, redeemCode, redeemEmailLink, requestEmailLink, setupFinish, setupStart, signOut } from "../auth";
import { base32, otpauthUrl } from "../crypto";
import { isLive } from "../env";
import { seedCoach } from "../seed";

export type FormState = { error?: string; ok?: boolean } & Record<string, unknown>;
const str = (f: FormData, k: string, max = 200) => String(f.get(k) ?? "").slice(0, max);

function liveOnly() {
  if (!isLive()) throw new Error("live mode only");
}

export async function rhysSignInAction(_: FormState, f: FormData): Promise<FormState> {
  liveOnly();
  const r = await coachSignIn(str(f, "email"), str(f, "password", 200), str(f, "code", 12).replace(/\s/g, ""));
  if (!r.ok) return { error: r.error };
  redirect("/rhys");
}

export async function codeSignInAction(_: FormState, f: FormData): Promise<FormState> {
  liveOnly();
  const r = await redeemCode(str(f, "code", 20));
  if (!r.ok) return { error: r.error };
  redirect("/app");
}

export async function emailLinkAction(_: FormState, f: FormData): Promise<FormState> {
  liveOnly();
  const r = await requestEmailLink(str(f, "email"));
  return r.ok ? { ok: true } : { error: r.error };
}

export async function emailLinkSignInAction(_: FormState, f: FormData): Promise<FormState> {
  liveOnly();
  const r = await redeemEmailLink(str(f, "token", 100));
  if (!r.ok) return { error: r.error };
  redirect("/app");
}

export async function setupStartAction(_: FormState, f: FormData): Promise<FormState> {
  liveOnly();
  const token = str(f, "token", 200);
  const r = await setupStart({ token, name: str(f, "name", 80), email: str(f, "email"), password: str(f, "password", 200) });
  if (!r.ok) return { error: r.error };
  const url = otpauthUrl(r.secret, r.email, "RDH Coaching");
  const qr = await QRCode.toDataURL(url, { margin: 1, width: 240, errorCorrectionLevel: "M" });
  return { ok: true, step: 2, qr, secret: base32(r.secret).replace(/(.{4})/g, "$1 ").trim(), token };
}

export async function setupFinishAction(_: FormState, f: FormData): Promise<FormState> {
  liveOnly();
  const r = await setupFinish(str(f, "token", 200), str(f, "code", 12).replace(/\s/g, ""), seedCoach);
  if (!r.ok) return { error: r.error, step: 2, qr: str(f, "qr", 20_000), secret: str(f, "secret", 80), token: str(f, "token", 200) };
  // once, straight after setup: pick a colour (or skip), then Today
  redirect("/rhys/colour");
}

export async function acceptInviteAction(_: FormState, f: FormData): Promise<FormState> {
  liveOnly();
  const r = await acceptInvite(str(f, "token", 100));
  if (!r.ok) return { error: r.error };
  redirect("/app/welcome");
}

export async function deviceCodeAction(): Promise<FormState> {
  liveOnly();
  const r = await makeDeviceCode();
  return r.ok ? { ok: true, code: r.code } : { error: r.error };
}

export async function signOutAction(): Promise<void> {
  liveOnly();
  await signOut();
  redirect("/signin");
}

export async function passkeySignInOptionsAction() {
  liveOnly();
  return passkeySignInOptions();
}

export async function passkeySignInAction(response: AuthenticationResponseJSON) {
  liveOnly();
  return passkeySignIn(response);
}

export async function passkeyAddOptionsAction() {
  liveOnly();
  return passkeyRegisterOptions();
}

export async function passkeyAddAction(response: RegistrationResponseJSON, label: string) {
  liveOnly();
  const r = await passkeyRegisterVerify(response, label);
  revalidatePath("/app/account");
  return r;
}

export async function passkeyRemoveAction(id: string) {
  liveOnly();
  const r = await removePasskey(id);
  revalidatePath("/app/account");
  return r;
}
