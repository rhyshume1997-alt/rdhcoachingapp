"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Wordmark } from "@/components/brand/Wordmark";
import { ThemeToggle } from "@/components/theme/ThemeToggle";
import { signOutAction } from "@/server/actions/auth";
import { turnOffPush } from "./push-client";

const ITEMS = [
  { label: "Today", href: "/rhys" },
  { label: "Clients", href: "/rhys/clients" },
  { label: "Check-ins", href: "/rhys/check-ins" },
  { label: "Bookings", href: "/rhys/bookings" },
  { label: "Goals & cardio", href: "/rhys/goals" },
  { label: "Updates", href: "/rhys/updates" },
  { label: "Library", href: "/rhys/library" },
  { label: "Proof", href: "/rhys/proof" },
  { label: "Reminders", href: "/rhys/automations" },
  { label: "Questions & habits", href: "/rhys/setup" },
  { label: "Exercises", href: "/rhys/exercises" },
];

export function RhysRail({ waiting = 0 }: { waiting?: number }) {
  const path = usePathname();
  const current = (href: string) => (href === "/rhys" ? path === "/rhys" : path.startsWith(href));
  return (
    <aside className="rail" aria-label="Coach navigation">
      <div className="brand"><Wordmark height={24} /></div>
      {ITEMS.map((it) => (
        <Link key={it.href} href={it.href} className="nav-i" aria-current={current(it.href) ? "page" : undefined}>
          {it.label}{it.href === "/rhys/check-ins" && waiting > 0 && <span className="c hot">{waiting}</span>}
        </Link>
      ))}
      <div className="sp" />
      <div style={{ padding: "0 0 10px" }}><ThemeToggle /></div>
      <form action={async () => { await turnOffPush().catch(() => {}); await signOutAction(); }}><button className="nav-i" style={{ width: "100%" }}>Sign out</button></form>
    </aside>
  );
}
