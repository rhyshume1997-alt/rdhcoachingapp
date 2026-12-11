"use client";

import { useConfirm } from "@/components/ui/Confirm";
import { browserSupportsWebAuthn, startAuthentication, startRegistration } from "@simplewebauthn/browser";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import type { PasskeyRow } from "@/server/auth";
import { passkeyAddAction, passkeyAddOptionsAction, passkeyRemoveAction, passkeySignInAction, passkeySignInOptionsAction } from "@/server/actions/auth";

const cancelled = (e: unknown) => e instanceof Error && (e.name === "NotAllowedError" || e.name === "AbortError");

function deviceLabel(): string {
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return "iPhone";
  if (/iPad/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)) return "iPad";
  if (/Android/.test(ua)) return "Android phone";
  if (/Mac/.test(ua)) return "Mac";
  if (/Windows/.test(ua)) return "Windows computer";
  return "This device";
}

/** On the sign-in page: Face ID, fingerprint or screen lock, if this phone can do it. */
export function PasskeySignIn() {
  const router = useRouter();
  const { emit } = useFeedback();
  const [can, setCan] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { setCan(browserSupportsWebAuthn()); }, []);
  if (!can) return null;
  const go = async () => {
    setBusy(true); setErr(null);
    try {
      const o = await passkeySignInOptionsAction();
      if (!o.ok) { setErr(o.error); return; }
      const res = await startAuthentication({ optionsJSON: o.options });
      const r = await passkeySignInAction(res);
      if (!r.ok) { emit("warning"); setErr(r.error); return; }
      emit("success");
      router.replace("/app");
    } catch (e) {
      setErr(cancelled(e) ? null : "That didn't work. Use a code instead.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div style={{ display: "grid", gap: 8 }}>
      <button type="button" className="btn btn-line btn-lg btn-block" disabled={busy} onClick={() => void go()}>{busy ? "Checking…" : "Sign in with Face ID or fingerprint"}</button>
      <p className="t-xs dim" style={{ margin: 0 }}>Works once you&apos;ve set it up on this phone under Your account.</p>
      {err && <p className="auth-err" role="alert">{err}</p>}
    </div>
  );
}

/** On Account: add this phone, see the others, remove one. */
export function PasskeyList({ keys }: { keys: PasskeyRow[] }) {
  const [ask, confirmNode] = useConfirm();
  const router = useRouter();
  const { emit } = useFeedback();
  const [can, setCan] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok?: string; err?: string }>({});
  useEffect(() => { setCan(browserSupportsWebAuthn()); }, []);
  const add = async () => {
    setBusy(true); setMsg({});
    try {
      const o = await passkeyAddOptionsAction();
      if (!o.ok) { setMsg({ err: o.error }); return; }
      const res = await startRegistration({ optionsJSON: o.options });
      const r = await passkeyAddAction(res, deviceLabel());
      if (!r.ok) { emit("warning"); setMsg({ err: r.error }); return; }
      emit("success"); setMsg({ ok: "Done. Next time, sign in with Face ID or fingerprint." });
      router.refresh();
    } catch (e) {
      setMsg(cancelled(e) ? {} : { err: "That didn't work on this phone. You can still sign in with a code." });
    } finally {
      setBusy(false);
    }
  };
  const remove = async (k: PasskeyRow) => {
    if (!(await ask({ title: "Remove it?", body: `You'll need a code to sign in on ${k.label || "this device"} again.`, yes: "Remove it", no: "Keep it" }))) return;
    const r = await passkeyRemoveAction(k.id);
    if (r.ok) { setMsg({ ok: "Removed." }); router.refresh(); } else setMsg({ err: r.error });
  };
  return (
    <div className="lv-form" style={{ display: "grid", gap: 10 }}>
      {confirmNode}
      {keys.length > 0 && (
        <ul className="rm-list" aria-label="Your passkeys">
          {keys.map((k) => (
            <li key={k.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
              <span>
                <span className="rm-t" style={{ display: "block" }}>{k.label || "Passkey"}</span>
                <span className="t-xs dim">Added {k.createdAt}{k.lastUsedAt ? ` · last used ${k.lastUsedAt}` : ""}</span>
              </span>
              <button className="btn btn-ghost t-xs" onClick={() => void remove(k)} aria-label={`Remove ${k.label || "passkey"}`}>Remove</button>
            </li>
          ))}
        </ul>
      )}
      {can === false ? (
        <p className="t-s muted" style={{ margin: 0 }}>This browser can&apos;t do Face ID or fingerprint sign-in. Codes still work.</p>
      ) : can ? (
        <button className="btn btn-line btn-lg btn-block" disabled={busy} onClick={() => void add()}>{busy ? "Waiting for your phone…" : keys.length ? "Add this phone too" : "Set it up on this phone"}</button>
      ) : null}
      {msg.ok && <p className="t-s" role="status" style={{ margin: 0 }}>{msg.ok}</p>}
      {msg.err && <p className="lv-err" role="alert">{msg.err}</p>}
    </div>
  );
}
