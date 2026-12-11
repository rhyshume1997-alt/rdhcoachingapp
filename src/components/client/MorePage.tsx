"use client";

import Link from "next/link";
import { ClientShell, ProtoBar } from "./ClientShell";
import "./extras.css";
import { Wordmark } from "@/components/brand/Wordmark";
import { ThemeToggle } from "@/components/theme/ThemeToggle";
import { BackLink } from "@/components/ui/BackLink";
import { ColourPicker } from "@/components/theme/ColourPicker";

export const MORE: { href: string; title: string; sub: string; group: "coaching" | "you" | "account" }[] = [
  { href: "/client/book", title: "Book a session", sub: "See Rhys's free slots", group: "coaching" },
  { href: "/client/message", title: "Message Rhys", sub: "In the app, or WhatsApp", group: "coaching" },
  { href: "/client/exercises", title: "Exercises", sub: "How to do each one", group: "coaching" },
  { href: "/client/library", title: "Library", sub: "Guides and videos from Rhys", group: "coaching" },
  { href: "/client/goals", title: "Your goals", sub: "And the route to each", group: "you" },
  { href: "/client/cardio", title: "Log cardio", sub: "Anything outside your plan", group: "you" },
  { href: "/client/roadmap", title: "Roadmap", sub: "Your phases with Rhys", group: "you" },
  { href: "/client/reminders", title: "Reminders", sub: "What Rhys sends you", group: "you" },
  { href: "/client/billing", title: "Plan & payments", sub: "Card, bank details, invoices", group: "account" },
  { href: "/client/refer", title: "Bring a friend", sub: "They get money off", group: "account" },
];

const GROUPS = [
  { id: "coaching", label: "With Rhys" },
  { id: "you", label: "You" },
  { id: "account", label: "Account" },
] as const;

/** Everything that isn't one of the five tabs, one tap away. */
export function MorePage() {
  return (
    <ClientShell active="coach">
      <ProtoBar items={[{ href: "/client", label: "← Today" }]} />
      <BackLink href="/client" label="Today" />
      <header className="app-top">
        <Wordmark height={20} />
        <div className="right"><ThemeToggle compact /></div>
      </header>
      <section className="section" style={{ paddingBottom: 14 }}>
        <div className="label accent">More</div>
        <h1 className="d-xl" style={{ margin: "8px 0 0" }}>Everything else</h1>
      </section>
      {GROUPS.map((g) => (
        <section key={g.id} className="section" aria-label={g.label} style={{ paddingBottom: 18 }}>
          <div className="sec-head"><span className="label">{g.label}</span></div>
          <div className="mo-grid">
            {MORE.filter((m) => m.group === g.id).map((m) => (
              <Link key={m.href} href={m.href} className="mo-tile">
                <b>{m.title}</b>
                <span>{m.sub}</span>
              </Link>
            ))}
          </div>
        </section>
      ))}
      <section className="section" aria-label="Colour and theme" style={{ paddingBottom: 18 }}>
        <div className="sec-head"><span className="label">Colour and theme</span></div>
        {/* the demo keeps it on this phone only; the live app saves it to the account */}
        <ColourPicker mode="settings" />
      </section>
      <div style={{ height: 24 }} />
    </ClientShell>
  );
}
