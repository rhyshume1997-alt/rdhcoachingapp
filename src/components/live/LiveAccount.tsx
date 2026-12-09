"use client";

import { useActionState } from "react";
import { deviceCodeAction, signOutAction, type FormState } from "@/server/actions/auth";
import { turnOffPush } from "./push-client";

export function DeviceCode() {
  const [s, act, pending] = useActionState<FormState>(async () => deviceCodeAction(), {});
  return (
    <div className="lv-form">
      {s.code ? (
        <>
          <div className="lv-code">{String(s.code)}</div>
          <p className="t-s muted" style={{ margin: 0 }}>Open the app on the other phone (or the one on your home screen), tap &ldquo;Got a code?&rdquo; and type this. It works once, for 10 minutes.</p>
        </>
      ) : null}
      {s.error && <p className="lv-err">{s.error}</p>}
      <form action={act}><button className="btn btn-line btn-lg btn-block" disabled={pending}>{s.code ? "Make a new code" : "Get a sign-in code"}</button></form>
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
