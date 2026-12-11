"use client";

import Link from "next/link";
import { Wordmark } from "@/components/brand/Wordmark";
import { ThemeToggle } from "@/components/theme/ThemeToggle";
import { PhoneNav } from "@/components/ui/PhoneNav";
import { I } from "@/components/client/icons";

type Page = "today" | "setup" | "library" | "updates" | "plans" | "onboarding" | "automations" | "bookings" | "goals" | "content" | "business" | "integrations";

// Built pages are links. The rest are shown so the shape of the workspace is clear,
// but they're marked as not built yet rather than pretending to work.
const ITEMS: { label: string; href?: string; page?: Page; count?: string; hot?: boolean }[] = [
  { label: "Today", href: "/coach", page: "today" },
  { label: "Clients", count: "38" },
  { label: "Onboarding", href: "/coach/onboarding", page: "onboarding" },
  { label: "Check-ins", count: "7", hot: true },
  { label: "Bookings", href: "/coach/bookings", page: "bookings" },
  { label: "Goals & cardio", href: "/coach/goals", page: "goals" },
  { label: "Questions & habits", href: "/coach/setup", page: "setup" },
  { label: "Messages", count: "5", hot: true },
  { label: "Announcements & files", href: "/coach/updates", page: "updates" },
  { label: "Automations", href: "/coach/automations", page: "automations" },
  { label: "Programmes" },
  { label: "Roadmaps & meal plans", href: "/coach/plans", page: "plans" },
  { label: "Exercise swaps", href: "/coach/library", page: "library" },
  { label: "Library & demos", href: "/coach/content", page: "content" },
  { label: "Payments & referrals", href: "/coach/business", page: "business" },
  { label: "Connections", href: "/coach/integrations", page: "integrations" },
];

/** on a phone, the four along the bottom (the rest are under More) */
const PHONE_MAIN: Partial<Record<Page, (p: { size?: number }) => React.ReactNode>> = { today: I.today, bookings: I.clock, goals: I.progress, setup: I.note };

export function CoachRail({ current, onSearch }: { current: Page; onSearch?: () => void }) {
  const phone = (it: (typeof ITEMS)[number]) => ({ label: it.label, href: it.href ?? "", current: it.page === current, off: !it.href });
  return (
    <>
    <PhoneNav label="Coach navigation"
      main={ITEMS.filter((it) => it.page && PHONE_MAIN[it.page]).map((it) => ({ ...phone(it), icon: PHONE_MAIN[it.page!]! }))}
      groups={[{ items: ITEMS.map(phone) }]}
      footer={<ThemeToggle />} />
    <aside className="rail" aria-label="Coach navigation">
      <div className="brand"><Wordmark height={24} /></div>
      {ITEMS.map((it) =>
        it.href ? (
          <Link key={it.label} href={it.href} className="nav-i" aria-current={it.page === current ? "page" : undefined}>
            {it.label}{it.count && <span className={`c ${it.hot ? "hot" : ""}`}>{it.count}</span>}
          </Link>
        ) : (
          <span key={it.label} className="nav-i off" aria-disabled="true" title="Not built in the prototype yet">
            {it.label}{it.count && <span className={`c ${it.hot ? "hot" : ""}`}>{it.count}</span>}
          </span>
        ),
      )}
      <div className="sp" />
      <div style={{ padding: "0 0 10px" }}><ThemeToggle /></div>
      {onSearch && <button className="search-hint" onClick={onSearch}>Search or jump to… <span className="kbd">⌘K</span></button>}
    </aside>
    </>
  );
}
