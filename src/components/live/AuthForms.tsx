"use client";

import { safeAction } from "@/components/feedback/useSafeTransition";
import { keepForm } from "./keep-form";
import Link from "next/link";
import { useActionState, useState } from "react";
import { Wordmark } from "@/components/brand/Wordmark";
import { ThemeToggle } from "@/components/theme/ThemeToggle";
import "@/components/client/client.css";
import "@/components/client/onboarding.css";
import { PasskeySignIn } from "./Passkeys";
import { acceptInviteAction, codeSignInAction, emailLinkAction, emailLinkSignInAction, rhysSignInAction, setupFinishAction, setupStartAction, type FormState } from "@/server/actions/auth";

function Frame({ children }: { children: React.ReactNode }) {
  return (
    <div className="app" style={{ paddingBottom: 0 }}>
      <header className="app-top"><Wordmark height={22} /><div className="right"><ThemeToggle compact /></div></header>
      <main className="auth">{children}</main>
    </div>
  );
}
const Err = ({ s }: { s: FormState }) => (s.error ? <p className="auth-err" role="alert">{s.error}</p> : null);

export function SignInLive({ rhys, canEmail = false }: { rhys: boolean; canEmail?: boolean }) {
  const [codeState, codeAction, codePending] = useActionState(safeAction(codeSignInAction), {});
  const [mailState, mailAction, mailPending] = useActionState(safeAction(emailLinkAction), {});
  const [rhysState, rhysAction, rhysPending] = useActionState(safeAction(rhysSignInAction), {});
  const [code, setCode] = useState("");
  if (rhys) {
    return (
      <Frame>
        <div><div className="label accent">Rhys</div><h1 className="d-xl">Sign in.</h1></div>
        <form onSubmit={keepForm(rhysAction)} style={{ display: "grid", gap: 12 }}>
          <label className="st-field"><span>Email</span><input name="email" type="email" autoComplete="username" required /></label>
          <label className="st-field"><span>Password</span><input name="password" type="password" autoComplete="current-password" required /></label>
          <label className="st-field"><span>Code from your authenticator app</span><input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" maxLength={7} required /></label>
          <Err s={rhysState} />
          <button className="btn btn-accent btn-lg btn-block" type="submit" disabled={rhysPending}>{rhysPending ? "Checking…" : "Sign in"}</button>
        </form>
        <p className="auth-foot">Client? <Link href="/signin">Sign in with a code</Link></p>
      </Frame>
    );
  }
  const fmt = (v: string) => {
    const c = v.toUpperCase().replace(/[^0-9A-Z]/g, "").slice(0, 8);
    return c.length > 4 ? `${c.slice(0, 4)}-${c.slice(4)}` : c;
  };
  return (
    <Frame>
      <div><div className="label accent">Sign in</div><h1 className="d-xl">Welcome back.</h1></div>
      <PasskeySignIn />
      <p>Or type the 8-character code from Rhys, or from the app on a phone you&apos;re already signed in on. Each code works once.</p>
      <form onSubmit={keepForm(codeAction)} style={{ display: "grid", gap: 12 }}>
        <label className="st-field"><span>Sign-in code</span>
          <input name="code" value={code} onChange={(e) => setCode(fmt(e.target.value))} autoCapitalize="characters" autoComplete="one-time-code" spellCheck={false} placeholder="ABCD-1234" style={{ letterSpacing: ".12em", fontVariantNumeric: "tabular-nums" }} required />
        </label>
        <Err s={codeState} />
        <button className="btn btn-accent btn-lg btn-block" type="submit" disabled={codePending || code.replace("-", "").length !== 8}>{codePending ? "Checking…" : "Sign in"}</button>
      </form>
      {canEmail && (
        mailState.ok ? (
          <p className="auth-ok" role="status">If that email&apos;s one Rhys has for you, a sign-in link is on its way. It works once, for 15 minutes. Check spam if it&apos;s not there.</p>
        ) : (
          <form onSubmit={keepForm(mailAction)} style={{ display: "grid", gap: 12, borderTop: "1px solid var(--line)", paddingTop: 16 }}>
            <label className="st-field"><span>No code? Get a link by email</span><input name="email" type="email" autoComplete="email" inputMode="email" placeholder="you@example.com" required /></label>
            <Err s={mailState} />
            <button className="btn btn-line btn-lg btn-block" type="submit" disabled={mailPending}>{mailPending ? "Sending…" : "Email me a link"}</button>
          </form>
        )
      )}
      <p className="auth-foot">New here? You join from the invite link Rhys sends you. Rhys? <Link href="/signin?as=rhys">Sign in here</Link></p>
    </Frame>
  );
}

export function EmailLinkLive({ token, good }: { token: string; good: boolean }) {
  const [s, act, pending] = useActionState(safeAction(emailLinkSignInAction), {});
  if (!good) {
    return (
      <Frame>
        <div><div className="label accent">Sign in</div><h1 className="d-xl">This link&apos;s no good.</h1></div>
        <p>It&apos;s been used, or it&apos;s more than 15 minutes old. Ask for a new one.</p>
        <Link className="btn btn-line btn-lg btn-block" href="/signin">Back to sign in</Link>
      </Frame>
    );
  }
  return (
    <Frame>
      <div><div className="label accent">Sign in</div><h1 className="d-xl">Nearly there.</h1></div>
      <p>Tap below to sign in on this phone. The link works once.</p>
      <form onSubmit={keepForm(act)} style={{ display: "grid", gap: 12 }}>
        <input type="hidden" name="token" value={token} />
        <Err s={s} />
        <button className="btn btn-accent btn-lg btn-block" type="submit" disabled={pending}>{pending ? "Signing in…" : "Sign in"}</button>
      </form>
    </Frame>
  );
}

export function SetupLive() {
  const [s1, start, p1] = useActionState(safeAction(setupStartAction), {});
  const [s2, finish, p2] = useActionState(safeAction(setupFinishAction), {});
  const step2 = s2.step === 2 ? s2 : s1.step === 2 ? s1 : null;
  if (!step2) {
    return (
      <Frame>
        <div><div className="label accent">First time</div><h1 className="d-xl">Set up your account.</h1></div>
        <p>This only works once. The setup token is <code>SETUP_TOKEN</code> in the server&apos;s <code>.env</code>.</p>
        <form onSubmit={keepForm(start)} style={{ display: "grid", gap: 12 }}>
          <label className="st-field"><span>Setup token</span><input name="token" type="password" autoComplete="off" required /></label>
          <label className="st-field"><span>Your name</span><input name="name" autoComplete="name" defaultValue="Rhys" required /></label>
          <label className="st-field"><span>Email</span><input name="email" type="email" autoComplete="username" required /></label>
          <label className="st-field"><span>Password (12 characters or more)</span><input name="password" type="password" autoComplete="new-password" minLength={12} required /></label>
          <Err s={s1} />
          <button className="btn btn-accent btn-lg btn-block" type="submit" disabled={p1}>{p1 ? "Setting up…" : "Next"}</button>
        </form>
      </Frame>
    );
  }
  return (
    <Frame>
      <div><div className="label accent">Step 2 of 2</div><h1 className="d-xl">Add the authenticator.</h1></div>
      <p>Scan this in your authenticator app (1Password, Google Authenticator or similar), then type the code it shows.</p>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={String(step2.qr)} alt="QR code for your authenticator app" width={240} height={240} style={{ borderRadius: 6, background: "#fff", padding: 8, justifySelf: "start" }} />
      <p style={{ fontSize: 13 }}>Can&apos;t scan? Enter this key: <code style={{ userSelect: "all" }}>{String(step2.secret)}</code></p>
      <form onSubmit={keepForm(finish)} style={{ display: "grid", gap: 12 }}>
        <input type="hidden" name="token" value={String(step2.token)} />
        <input type="hidden" name="qr" value={String(step2.qr)} />
        <input type="hidden" name="secret" value={String(step2.secret)} />
        <label className="st-field"><span>6-digit code</span><input name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={7} required /></label>
        <Err s={s2} />
        <button className="btn btn-accent btn-lg btn-block" type="submit" disabled={p2}>{p2 ? "Checking…" : "Finish"}</button>
      </form>
    </Frame>
  );
}

export function InviteLive({ token, name }: { token: string; name: string | null }) {
  const [s, act, pending] = useActionState(safeAction(acceptInviteAction), {});
  if (!name) {
    return (
      <Frame>
        <div><div className="label accent">Invite</div><h1 className="d-xl">This link&apos;s no good.</h1></div>
        <p>It&apos;s been used, or it&apos;s more than 7 days old. Message Rhys for a new one. If you&apos;ve already joined, sign in with a code.</p>
        <Link className="btn btn-line btn-lg btn-block" href="/signin">Sign in with a code</Link>
      </Frame>
    );
  }
  return (
    <Frame>
      <div><div className="label accent">Invite from Rhys</div><h1 className="d-xl">Hi {name}.</h1></div>
      <p>Rhys has set up your account. Tap below to join. This link works once, on this phone.</p>
      <form onSubmit={keepForm(act)} style={{ display: "grid", gap: 12 }}>
        <input type="hidden" name="token" value={token} />
        <Err s={s} />
        <button className="btn btn-accent btn-lg btn-block" type="submit" disabled={pending}>{pending ? "Joining…" : "Join"}</button>
      </form>
      <p className="auth-foot">By joining you agree Rhys can see what you log here: training, check-ins, photos and food. Nobody else can.</p>
    </Frame>
  );
}
