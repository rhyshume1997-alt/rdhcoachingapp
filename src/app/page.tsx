import Link from "next/link";
import { Wordmark } from "@/components/brand/Wordmark";
import { ThemeToggle } from "@/components/theme/ThemeToggle";

const screens = [
  { n: "01", href: "/client", t: "Client · Today", d: "Training day, done, rest and fallen-behind states" },
  { n: "02", href: "/client/workout", t: "Client · Workout", d: "Fit it to your time, cues and demos, load calculator, notes, single-tap sets, offline-safe" },
  { n: "03", href: "/client/workout/complete", t: "Client · Session complete", d: "Summary, volume against last time, share card" },
  { n: "04", href: "/client/check-in", t: "Client · Weekly check-in", d: "Questions, progress photos and images, draft saved on the phone" },
  { n: "05", href: "/coach", t: "Coach · Workspace", d: "Attention queue, ⌘K palette, J/K navigation, 30-second macro edits" },
  { n: "06", href: "/coach/setup", t: "Coach · Questions & habits", d: "Your check-in questions and daily habits for each tier. Publish, and that tier gets them" },
  { n: "07", href: "/coach/library", t: "Coach · Exercise swaps", d: "What a client gets offered when the kit's taken. Your picks first, then the same muscles" },
  { n: "08", href: "/coach/updates", t: "Coach · Announcements & files", d: "Send to everyone, a tier or a few clients. Upload PDFs. Wins worth a message, picked from their logs" },
  { n: "09", href: "/client/coach", t: "Client · From Rhys", d: "Announcements, files and the wins Rhys has sent" },
  { n: "10", href: "/client/progress", t: "Client · Progress", d: "Since you started: lifts then and now, Rhys's targets, milestones, timeline" },
  { n: "11", href: "/client/roadmap", t: "Client · Roadmap", d: "Where they are in the plan, and whether each aim is on track" },
  { n: "12", href: "/client/food", t: "Client · Meal plan", d: "Rhys's plan for training and rest days, with like-for-like swaps" },
  { n: "13", href: "/coach/plans", t: "Coach · Roadmaps & meal plans", d: "Plan phases and aims, see how each client is doing, build and publish meal plans from CoFID foods" },
  { n: "14", href: "/login", t: "Sign in", d: "Face ID or fingerprint, or an email link. Every client has their own login (demo)" },
  { n: "15", href: "/join/k7m2q9w4xh3p", t: "Client · Invite link", d: "What a new client opens first. Works once" },
  { n: "16", href: "/client/start", t: "Client · Start here", d: "Rhys's welcome, then one step at a time: install, a tour of the app, a practice set" },
  { n: "17", href: "/coach/onboarding", t: "Coach · Onboarding", d: "Invite links, welcome Looms, your note, the steps everyone gets, and who's done what" },
  { n: "18", href: "/coach/automations", t: "Coach · Automations", d: "Reminders you set: check-in, training days, finish setting up. Plus your morning list of who needs you" },
  { n: "19", href: "/client/reminders", t: "Client · Reminders", d: "What's been sent, what they get, quiet hours, notifications on the phone" },
];

export default function Index() {
  return (
    <main style={{ maxWidth: 1100, margin: "0 auto", padding: "48px 32px 80px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}><Wordmark height={30} /><ThemeToggle /></div>
      <h1 className="d-xxl" style={{ margin: "48px 0 16px", maxWidth: 900 }}>Coaching app<br />phase 0 prototype</h1>
      <p className="muted" style={{ fontSize: 18, maxWidth: 640, margin: 0 }}>
        Synthetic data only. Workout sets are saved to this browser&apos;s IndexedDB so a refresh mid-session keeps everything. Nothing is sent anywhere.
      </p>
      <div style={{ marginTop: 48, borderTop: "1px solid var(--line)" }}>
        {screens.map((s) => (
          <Link key={s.href} href={s.href} style={{ display: "grid", gridTemplateColumns: "80px 1fr auto", alignItems: "baseline", gap: 16, padding: "22px 0", borderBottom: "1px solid var(--line)", textDecoration: "none" }}>
            <span className="d-m accent">{s.n}</span>
            <span><span className="d-m" style={{ display: "block" }}>{s.t}</span><span className="muted">{s.d}</span></span>
            <span className="label">Open →</span>
          </Link>
        ))}
      </div>
    </main>
  );
}
