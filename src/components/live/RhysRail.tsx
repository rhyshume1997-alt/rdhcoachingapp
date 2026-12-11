"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Wordmark } from "@/components/brand/Wordmark";
import { ThemeToggle } from "@/components/theme/ThemeToggle";
import { signOutAction } from "@/server/actions/auth";
import { turnOffPush } from "./push-client";

type Count = "today" | "checkins" | "goals";
type Item = { label: string; href: string; count?: Count };

// day-to-day screens first, then the ones Rhys sets up now and then, with a hairline between
const DAILY: Item[] = [
  { label: "Today", href: "/rhys", count: "today" },
  { label: "Clients", href: "/rhys/clients" },
  { label: "Check-ins", href: "/rhys/check-ins", count: "checkins" },
  { label: "Bookings", href: "/rhys/bookings" },
  { label: "Goals & cardio", href: "/rhys/goals", count: "goals" },
  { label: "Numbers", href: "/rhys/insights" },
];
const SETUP: Item[] = [
  { label: "Templates", href: "/rhys/templates" },
  { label: "Updates", href: "/rhys/updates" },
  { label: "Library", href: "/rhys/library" },
  { label: "Proof", href: "/rhys/proof" },
  { label: "Reminders", href: "/rhys/automations" },
  { label: "Questions & habits", href: "/rhys/setup" },
  { label: "Exercises", href: "/rhys/exercises" },
  { label: "Weekly sets", href: "/rhys/volume" },
];

const WHAT: Record<Count, (n: number) => string> = {
  today: (n) => `${n} ${n === 1 ? "person needs" : "people need"} you`,
  checkins: (n) => `${n} waiting for a reply`,
  goals: (n) => `${n} waiting for a yes`,
};

export function RhysRail({ counts }: { counts?: Partial<Record<Count, number>> }) {
  const path = usePathname();
  const current = (href: string) => (href === "/rhys" ? path === "/rhys" : path.startsWith(href));
  const link = (it: Item) => {
    const n = it.count ? counts?.[it.count] ?? 0 : 0;
    return (
      <Link key={it.href} href={it.href} className="nav-i" aria-current={current(it.href) ? "page" : undefined}>
        {it.label}{n > 0 && <span className="c hot" title={WHAT[it.count!](n)}><span aria-hidden>{n}</span><span className="sr-only">, {WHAT[it.count!](n)}</span></span>}
      </Link>
    );
  };
  return (
    <aside className="rail" aria-label="Coach navigation">
      <div className="brand"><Wordmark height={24} /></div>
      {DAILY.map(link)}
      <hr className="rail-div" />
      {SETUP.map(link)}
      <div className="sp" />
      <div style={{ padding: "0 0 10px" }}><ThemeToggle /></div>
      <form action={async () => { await turnOffPush().catch(() => {}); await signOutAction(); }}><button className="nav-i" style={{ width: "100%" }}>Sign out</button></form>
    </aside>
  );
}
