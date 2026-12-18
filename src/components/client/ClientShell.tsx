"use client";

import Link from "next/link";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { SectionIntro } from "./SectionIntro";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { I } from "./icons";
import { DEMO_MORE, LIVE_MORE } from "./nav-items";
import { Wordmark } from "@/components/brand/Wordmark";
import { LinkPending } from "@/components/live/LinkPending";
import { uiCssVars } from "@/lib/motion/tokens";
import "./client.css";
import "./layout.css";
import { useIdleAssets } from "@/components/live/useIdleAssets";

const tabs = [
  { id: "today", label: "Today", href: "/client", icon: I.today },
  { id: "train", label: "Train", href: "/client/workout", icon: I.train },
  { id: "food", label: "Food", href: "/client/food", icon: I.food },
  { id: "progress", label: "Progress", href: "/client/progress", icon: I.progress },
  { id: "more", label: "More", href: "/client/more", icon: I.more },
] as const;

/** The live app's tabs: the four places people go every day, and More for the rest. */
const liveTabs = [
  { id: "today", label: "Today", href: "/app", icon: I.today },
  { id: "train", label: "Train", href: "/app/train", icon: I.train },
  { id: "food", label: "Food", href: "/app/food", icon: I.food },
  { id: "progress", label: "Progress", href: "/app/progress", icon: I.progress },
  { id: "more", label: "More", href: "/app/more", icon: I.more },
] as const;

export type ClientTab = (typeof tabs)[number]["id"];

/**
 * The client app's frame. One tree for every screen size, laid out by CSS (layout.css), so the
 * server sends the same page to a phone and a laptop and nothing flashes:
 * - phone (to 767px): one column and the five tabs along the bottom, each an icon and a word
 * - tablet (768 to 1023px): a wider column, still with the bottom tabs
 * - laptop (1024px up): the tabs become a side nav with More's places listed under them (the same
 *   rows as the More page, in the same order), and the page gets a wider area (`wide` pages lay
 *   out in columns there)
 * `hideTabs` screens (the workout, the welcome steps) stay one focused column at any size; `read`
 * (the check-in) makes that column a comfortable reading width on anything bigger than a phone.
 */
export function ClientShell({ active, children, hideTabs = false, live = false, wide = false, read = false }: { active: ClientTab; children: ReactNode; hideTabs?: boolean; live?: boolean; wide?: boolean; read?: boolean }) {
  const path = usePathname() ?? "";
  const { emit } = useFeedback();
  useIdleAssets(live && !hideTabs ? "daily" : null);
  const more = live ? LIVE_MORE : DEMO_MORE;
  const here = (href: string) => path === href || path.startsWith(`${href}/`);
  const extra = more.find((m) => here(m.href));
  return (
    <div className="app" data-nav={hideTabs ? undefined : ""} data-wide={wide ? "" : undefined} data-read={read ? "" : undefined} style={hideTabs ? { ...uiCssVars, paddingBottom: 0 } : uiCssVars}>
      {(path === "/client/food" || path === "/app/food") && <SectionIntro section="food" />}
      <div className="app-main">{children}</div>
      {!hideTabs && (
        <nav className="tabbar" aria-label="Main">
          <div className="side-brand"><Wordmark height={22} /></div>
          {(live ? liveTabs : tabs).map((t) => (
            // data-on: this tab's part of the app (the phone's highlight). aria-current: the page
            // itself, unless a side-nav link below is a closer match
            <Link onNavigate={() => emit("selection")} key={t.id} href={t.href} className="tab" data-tour={`tab-${t.id}`} data-on={t.id === active ? "" : undefined} aria-current={t.id === active && !extra ? "page" : undefined}>
              <t.icon size={22} />
              {t.label}
                <LinkPending />
            </Link>
          ))}
          <hr className="side-rule" />
          {more.map((m) => (
            <Link prefetch={false} onNavigate={() => emit("selection")} key={m.href} href={m.href} className="tab side-x" aria-current={extra === m ? "page" : undefined}>
              <m.icon size={18} />
              {m.title}
            </Link>
          ))}
        </nav>
      )}
    </div>
  );
}

/** Prototype only: jump between screens and states. Hidden below 1100px wide. */
export function ProtoBar({ items }: { items: { href: string; label: string; current?: boolean }[] }) {
  return (
    <div className="proto-bar" aria-label="Prototype navigation">
      <div className="pt">Prototype · synthetic data</div>
      {items.map((i) => (
        <Link key={i.href} href={i.href} aria-current={i.current ? "true" : undefined}>
          {i.label}
        </Link>
      ))}
    </div>
  );
}
