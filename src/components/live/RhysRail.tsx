"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Wordmark } from "@/components/brand/Wordmark";
import { ThemeToggle } from "@/components/theme/ThemeToggle";
import { PhoneNav } from "@/components/ui/PhoneNav";
import { I } from "@/components/client/icons";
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
  { label: "Settings", href: "/rhys/settings" },
];
/** on a phone, the four along the bottom (the rest are under More) */
const PHONE_MAIN: Record<string, (p: { size?: number }) => React.ReactNode> = {
  "/rhys": I.today, "/rhys/clients": I.people, "/rhys/check-ins": I.note, "/rhys/bookings": I.clock,
};

const WHAT: Record<Count, (n: number) => string> = {
  today: (n) => `${n} ${n === 1 ? "person needs" : "people need"} you`,
  checkins: (n) => `${n} waiting for a reply`,
  goals: (n) => `${n} waiting for a yes`,
};

/**
 * Rhys's navigation. On a laptop: the rail down the left. On a phone (820px and under): the four
 * main places and More along the bottom, with every page, the theme switch and sign out in More's
 * sheet. Both are in the page; CSS shows the one that fits, so nothing flashes.
 */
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
  const phone = (it: Item) => {
    const n = it.count ? counts?.[it.count] ?? 0 : 0;
    return { label: it.label, href: it.href, current: current(it.href), count: n, countLabel: n > 0 ? WHAT[it.count!](n) : undefined };
  };
  const signOut = <form action={async () => { await turnOffPush().catch(() => {}); await signOutAction(); }}><button className="nav-i" style={{ width: "100%" }}>Sign out</button></form>;
  return (
    <>
      <aside className="rail" aria-label="Coach navigation">
        <div className="brand"><Wordmark height={24} /></div>
        {DAILY.map(link)}
        <hr className="rail-div" />
        {SETUP.map(link)}
        <div className="sp" />
        <div style={{ padding: "0 0 10px" }}><ThemeToggle /></div>
        {signOut}
      </aside>
      <PhoneNav label="Coach navigation"
        main={DAILY.filter((d) => PHONE_MAIN[d.href]).map((d) => ({ ...phone(d), icon: PHONE_MAIN[d.href]! }))}
        groups={[{ label: "Day to day", items: DAILY.map(phone) }, { label: "Setup", items: SETUP.map(phone) }]}
        footer={<><ThemeToggle />{signOut}</>} />
    </>
  );
}
