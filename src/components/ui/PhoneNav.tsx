"use client";

import Link from "next/link";
import { LinkPending } from "@/components/live/LinkPending";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { CloseX, useDismiss } from "./Dismiss";
import { I } from "@/components/client/icons";
import "./phone-nav.css";

type Icon = (p: { size?: number }) => ReactNode;
/** current: true or "page" on the page itself, "true" on a page that sits under it */
export type PhoneNavItem = { label: string; href: string; current: boolean | "page" | "true"; count?: number; countLabel?: string; off?: boolean; icon?: Icon; tour?: string };

/**
 * The coach side on a phone (up to 820px wide): the rail's four main places along the bottom and
 * "More", which opens a sheet with the rest, the theme switch and sign out. Every place has an icon
 * and a word. On anything wider the rail shows instead and this isn't displayed (rhys.css /
 * coach.css).
 */
export function PhoneNav({ main, groups, footer, label, moreTour }: {
  main: (PhoneNavItem & { icon: Icon })[];
  groups: { label?: string; items: PhoneNavItem[] }[];
  footer?: ReactNode;
  label: string;
  /** what the first-login walkthrough calls the More button (data-tour) */
  moreTour?: string;
}) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  useDismiss(open, close);
  const sheet = useRef<HTMLDivElement>(null);
  useEffect(() => { if (open) sheet.current?.querySelector<HTMLElement>("a,button")?.focus({ preventScroll: true }); }, [open]);
  // "More" is lit when the page is one of the places only the sheet reaches
  const inMore = !main.some((m) => m.current) && groups.some((g) => g.items.some((i) => i.current));
  const link = (it: PhoneNavItem, cls: string, body: ReactNode) => it.off
    ? <span key={it.label} className={`${cls} off`} aria-disabled="true">{body}</span>
    : <Link key={it.href} href={it.href} className={cls} aria-current={it.current === "true" ? "true" : it.current ? "page" : undefined} onClick={close} data-tour={it.tour}>{body}<LinkPending /></Link>;
  const count = (it: PhoneNavItem) => (it.count ?? 0) > 0 && <span className="pn-n"><span aria-hidden>{it.count}</span><span className="sr-only">, {it.countLabel ?? it.count}</span></span>;
  return (
    <>
      <nav className="pn-bar" aria-label={label}>
        {main.map((m) => link(m, "pn-tab", <><m.icon size={22} /><span>{m.label}</span>{count(m)}</>))}
        <button type="button" className="pn-tab" aria-haspopup="dialog" aria-expanded={open} data-on={inMore ? "" : undefined} data-tour={moreTour} onClick={() => setOpen(true)}>
          <I.more size={22} /><span>More</span>
        </button>
      </nav>
      {open && (
        <>
          <div className="pn-scrim" onClick={close} aria-hidden />
          <div ref={sheet} className="pn-sheet" role="dialog" aria-modal="true" aria-label="More">
            <CloseX onClose={close} />
            {groups.map((g, k) => (
              <div key={k} className="pn-group">
                {g.label && <div className="label">{g.label}</div>}
                {g.items.map((it) => link(it, "pn-link", <><span className="pn-w">{it.icon && <it.icon size={22} />}<span>{it.label}</span></span>{count(it)}</>))}
              </div>
            ))}
            {footer && <div className="pn-foot">{footer}</div>}
          </div>
        </>
      )}
    </>
  );
}
