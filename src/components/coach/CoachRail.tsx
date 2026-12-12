"use client";

import Link from "next/link";
import { Wordmark } from "@/components/brand/Wordmark";
import { ThemeToggle } from "@/components/theme/ThemeToggle";
import { PhoneNav } from "@/components/ui/PhoneNav";
import { I } from "@/components/client/icons";

type Page = "today" | "setup" | "library" | "updates" | "plans" | "onboarding" | "automations" | "bookings" | "goals" | "content" | "business" | "integrations";

// Built pages are links. The rest are shown so the shape of the workspace is clear,
// but they're marked as not built yet rather than pretending to work.
const ITEMS: { label: string; icon: (p: { size?: number }) => React.ReactNode; href?: string; page?: Page; count?: string; hot?: boolean }[] = [
  { label: "Today", icon: I.today, href: "/coach", page: "today" },
  { label: "Clients", icon: I.people, count: "38" },
  { label: "Onboarding", icon: I.user, href: "/coach/onboarding", page: "onboarding" },
  { label: "Check-ins", icon: I.inbox, count: "7", hot: true },
  { label: "Bookings", icon: I.calClock, href: "/coach/bookings", page: "bookings" },
  { label: "Goals & cardio", icon: I.flag, href: "/coach/goals", page: "goals" },
  { label: "Questions & habits", icon: I.checklist, href: "/coach/setup", page: "setup" },
  { label: "Messages", icon: I.chat, count: "5", hot: true },
  { label: "Announcements & files", icon: I.megaphone, href: "/coach/updates", page: "updates" },
  { label: "Automations", icon: I.bell, href: "/coach/automations", page: "automations" },
  { label: "Programmes", icon: I.stack },
  { label: "Roadmaps & meal plans", icon: I.progress, href: "/coach/plans", page: "plans" },
  { label: "Exercise swaps", icon: I.swap, href: "/coach/library", page: "library" },
  { label: "Library & demos", icon: I.book, href: "/coach/content", page: "content" },
  { label: "Payments & referrals", icon: I.calc, href: "/coach/business", page: "business" },
  { label: "Connections", icon: I.link, href: "/coach/integrations", page: "integrations" },
];

/** on a phone, the four along the bottom (the rest are under More) */
const PHONE_MAIN: Partial<Record<Page, (p: { size?: number }) => React.ReactNode>> = { today: I.today, bookings: I.calClock, goals: I.flag, setup: I.checklist };

export function CoachRail({ current, onSearch }: { current: Page; onSearch?: () => void }) {
  const phone = (it: (typeof ITEMS)[number]) => ({ label: it.label, href: it.href ?? "", icon: it.icon, current: it.page === current, off: !it.href });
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
          <Link key={it.label} href={it.href} className="nav-i nav-ico" aria-current={it.page === current ? "page" : undefined}>
            <span className="nav-ico-w"><it.icon size={20} /><span>{it.label}</span></span>{it.count && <span className={`c ${it.hot ? "hot" : ""}`}>{it.count}</span>}
          </Link>
        ) : (
          <span key={it.label} className="nav-i nav-ico off" aria-disabled="true" title="Not built in the prototype yet">
            <span className="nav-ico-w"><it.icon size={20} /><span>{it.label}</span></span>{it.count && <span className={`c ${it.hot ? "hot" : ""}`}>{it.count}</span>}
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
