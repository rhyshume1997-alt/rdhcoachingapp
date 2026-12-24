"use client";

import Link from "next/link";
import { LinkPending } from "@/components/live/LinkPending";
import { usePathname } from "next/navigation";
import { Wordmark } from "@/components/brand/Wordmark";
import { PhoneNav } from "@/components/ui/PhoneNav";
import { I } from "@/components/client/icons";
import { signOutAction } from "@/server/actions/auth";
import { clearDrafts } from "@/lib/drafts";
import { setRecording } from "./RecordMode";
import { turnOffPush } from "./push-client";
import { SETUP_PAGES, type NavIcon } from "./setup-pages";
import { useIdleAssets } from "./useIdleAssets";

type Count = "today" | "checkins" | "goals";
/** `also`: other pages that sit under this one, so it stays lit on them */
/** `tour`: what the first-login walkthrough points at (data-tour) */
type Item = { label: string; href: string; icon: NavIcon; count?: Count; also?: string[]; tour?: string };

// eight places, each an icon and a word. Everything Rhys sets once lives under Set up
const MAIN: Item[] = [
  { label: "Today", href: "/rhys", tour: "rhys-today", icon: I.today, count: "today" },
  { label: "Clients", href: "/rhys/clients", tour: "rhys-clients", icon: I.people },
  { label: "Groups", href: "/rhys/groups", icon: I.people },
  { label: "Check-ins", href: "/rhys/check-ins", tour: "rhys-checkins", icon: I.inbox, count: "checkins" },
  { label: "Bookings", href: "/rhys/bookings", tour: "rhys-bookings", icon: I.calClock },
  { label: "Goals", href: "/rhys/goals", icon: I.flag, count: "goals" },
  { label: "Numbers", href: "/rhys/insights", icon: I.bars },
  { label: "Set up", href: "/rhys/set-up", tour: "rhys-setup", icon: I.wrench, also: SETUP_PAGES.map((p) => p.href) },
];
const SETTINGS: Item = { label: "Appearance & settings", href: "/rhys/settings", icon: I.sliders };
/** on a phone, the four along the bottom; the rest are in More's sheet */
const PHONE_BAR = ["/rhys", "/rhys/clients", "/rhys/check-ins", "/rhys/bookings"];

const WHAT: Record<Count, (n: number) => string> = {
  today: (n) => `${n} ${n === 1 ? "person needs" : "people need"} you`,
  checkins: (n) => `${n} waiting for a reply`,
  goals: (n) => `${n} waiting for a yes`,
};

/**
 * Rhys's navigation. On a laptop: the rail down the left, seven places with Settings, the theme
 * switch and sign out at the bottom. On a phone (820px and under): Today, Clients, Check-ins and
 * Bookings along the bottom, and More, whose sheet has the rest. Both are in the page; CSS shows the
 * one that fits, so nothing flashes.
 */
export function RhysRail({ counts }: { counts?: Partial<Record<Count, number>> }) {
  const path = usePathname() ?? "";
  useIdleAssets(path === "/rhys" ? "coach" : null);
  const under = (href: string) => path === href || path.startsWith(`${href}/`);
  // "page" on the page itself, "true" on a page that sits under it (Set up on Templates, say)
  const current = (it: Item): "page" | "true" | undefined =>
    it.href === "/rhys" ? (path === "/rhys" ? "page" : undefined)
      : under(it.href) ? (path === it.href ? "page" : "true")
      : it.also?.some(under) ? "true" : undefined;
  const count = (it: Item) => (it.count ? counts?.[it.count] ?? 0 : 0);
  const link = (it: Item) => {
    const n = count(it);
    return (
      <Link key={it.href} href={it.href} className="nav-i nav-ico nav-big" aria-current={current(it)} data-tour={it.tour}>
        <span className="nav-ico-w"><it.icon size={20} /><span>{it.label}</span></span>
        {n > 0 && <span className="c hot" title={WHAT[it.count!](n)}><span aria-hidden>{n}</span><span className="sr-only">, {WHAT[it.count!](n)}</span></span>}
        <LinkPending />
      </Link>
    );
  };
  const phone = (it: Item) => {
    const n = count(it);
    return { label: it.label, href: it.href, icon: it.icon, current: current(it) ?? false, count: n, countLabel: n > 0 ? WHAT[it.count!](n) : undefined, tour: it.tour };
  };
  const tour = <Link prefetch={false} href="/rhys?tour=1" className="nav-i nav-big">Coach tour</Link>;
  const signOut = (
    <form action={async () => { clearDrafts(); setRecording(false); await turnOffPush().catch(() => {}); await signOutAction(); }}>
      <button className="nav-i nav-ico nav-big" style={{ width: "100%" }}><span className="nav-ico-w"><I.exit size={20} /><span>Sign out</span></span></button>
    </form>
  );
  return (
    <>
      <aside className="rail" aria-label="Coach navigation">
        <div className="brand"><Wordmark height={24} /></div>
        {MAIN.map(link)}
        <div className="sp" />
        <hr className="rail-div" />
        {tour}
        {link(SETTINGS)}
        {signOut}

      </aside>
      <PhoneNav label="Coach navigation" moreTour="rhys-more"
        main={MAIN.filter((m) => PHONE_BAR.includes(m.href)).map(phone)}
        groups={[{ items: [...MAIN.filter((m) => !PHONE_BAR.includes(m.href)), SETTINGS].map(phone).concat([phone({ label: "Coach tour", href: "/rhys?tour=1", icon: I.book })]) }]}
        footer={signOut} />
    </>
  );
}
