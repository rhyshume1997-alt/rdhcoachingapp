"use client";

import { safeAction } from "@/components/feedback/useSafeTransition";
import { SubmitButton, useActionPhase } from "@/components/feedback/Submit";
import { useActionState } from "react";
import { deviceCodeAction, signOutAction, type FormState } from "@/server/actions/auth";
import { turnOffPush } from "./push-client";

export function DeviceCode() {
  const [s, act, pending] = useActionState<FormState, FormData>(safeAction(async () => deviceCodeAction()), {});
  const phase = useActionPhase(pending, s);
  return (
    <div className="lv-form">
      {s.code ? (
        <>
          <div className="lv-code">{String(s.code)}</div>
          <p className="t-s muted" style={{ margin: 0 }}>Open the app on the other phone (or the one on your home screen), and type this on the sign-in page. It works once, for 10 minutes.</p>
        </>
      ) : null}
      {s.error && <p className="lv-err">{s.error}</p>}
      <form action={act}><SubmitButton className="btn btn-line btn-lg btn-block" phase={phase} haptic="selection" busyLabel="Making a code…" doneLabel="Code ready">{s.code ? "Make a new code" : "Get a sign-in code"}</SubmitButton></form>
    </div>
  );
}

/** Turns notifications off on this phone first, so nobody else's reminders land here. */
export function SignOutButton() {
  return (
    <form action={async () => { await turnOffPush().catch(() => {}); await signOutAction(); }}>
      <button className="btn btn-ghost btn-lg btn-block">Sign out on this phone</button>
    </form>
  );
}
