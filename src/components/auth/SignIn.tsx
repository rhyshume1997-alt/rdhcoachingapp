"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ClientShell, ProtoBar } from "@/components/client/ClientShell";
import "@/components/client/onboarding.css";
import { Wordmark } from "@/components/brand/Wordmark";
import { AuthPhoto } from "@/components/brand/AuthPhoto";
import { ThemeToggle } from "@/components/theme/ThemeToggle";
import { Pressable } from "@/components/motion/primitives";

/**
 * Sign in. Clients and Rhys each have their own account. No passwords: a one-time link by email,
 * or Face ID / fingerprint (a passkey) once it's set up on the phone. Phase 1 uses Better Auth
 * with the session in a secure, http-only cookie. In this prototype nothing is checked or sent.
 */
export function SignIn() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const ok = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  return (
    <ClientShell active="today" hideTabs>
      <ProtoBar items={[{ href: "/join/k7m2q9w4xh3p", label: "Invite link" }, { href: "/client/start", label: "Start here" }, { href: "/coach/onboarding", label: "Rhys's side →" }]} />
      <header className="app-top"><Wordmark height={22} /><div className="right"><ThemeToggle compact /></div></header>
      <AuthPhoto />
      <main className="auth">
        {!sent ? (
          <>
            <div>
              <div className="label accent">Sign in</div>
              <h1 className="d-xl">Welcome back.</h1>
            </div>
            <Pressable className="btn btn-line btn-lg btn-block" onClick={() => router.push("/client")}>Use Face ID or fingerprint</Pressable>
            <div className="auth-or">or</div>
            <form onSubmit={(e) => { e.preventDefault(); if (ok) setSent(true); }} style={{ display: "grid", gap: 12 }}>
              <label className="st-field"><span>Your email</span><input type="email" inputMode="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" /></label>
              <Pressable className="btn btn-accent btn-lg btn-block" type="submit" disabled={!ok}>Email me a sign-in link</Pressable>
            </form>
            <p className="auth-foot">New here? You&apos;ll need an invite from Rhys. Rhys? <Link href="/coach">Coach sign-in</Link></p>
          </>
        ) : (
          <>
            <div>
              <div className="label accent">Check your email</div>
              <h1 className="d-xl">Link sent.</h1>
            </div>
            <p>If <b style={{ color: "var(--ink)" }}>{email.trim()}</b> has an account, there&apos;s a link waiting. Tap it on this phone. It works once and runs out in 15 minutes.</p>
            <Pressable className="btn btn-accent btn-lg btn-block" onClick={() => router.push("/client")}>Open the link (demo)</Pressable>
            <button className="st-later" onClick={() => setSent(false)}>Use a different email</button>
          </>
        )}
        <p className="auth-demo">Demo only: there are no real accounts yet, so any email works and nothing is sent. Real sign-in comes with Phase 1.</p>
      </main>
    </ClientShell>
  );
}
