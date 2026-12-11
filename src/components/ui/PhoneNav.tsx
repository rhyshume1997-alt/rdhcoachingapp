"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { CloseX, useDismiss } from "./Dismiss";
import { I } from "@/components/client/icons";
import "./phone-nav.css";

export type PhoneNavItem = { label: string; href: string; current: boolean; count?: number; countLabel?: string; off?: boolean };

/**
 * The coach side on a phone (up to 820px wide): the rail's four main places along the bottom and
 * "More", which opens a sheet with every place, the theme switch and sign out. On anything wider
 * the rail shows instead and this isn't displayed (rhys.css / coach.css). Same links, same order.
 */
export function PhoneNav({ main, groups, footer, label }: {
  main: (PhoneNavItem & { icon: (p: { size?: number }) => ReactNode })[];
  groups: { label?: string; items: PhoneNavItem[] }[];
  footer?: ReactNode;
  label: string;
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
    : <Link key={it.href} href={it.href} className={cls} aria-current={it.current ? "page" : undefined} onClick={close}>{body}</Link>;
  const count = (it: PhoneNavItem) => (it.count ?? 0) > 0 && <span className="pn-n"><span aria-hidden>{it.count}</span><span className="sr-only">, {it.countLabel ?? it.count}</span></span>;
  return (
    <>
      <nav className="pn-bar" aria-label={label}>
        {main.map((m) => link(m, "pn-tab", <><m.icon size={22} /><span>{m.label}</span>{count(m)}</>))}
        <button type="button" className="pn-tab" aria-haspopup="dialog" aria-expanded={open} data-on={inMore ? "" : undefined} onClick={() => setOpen(true)}>
          <I.menu size={22} /><span>More</span>
        </button>
      </nav>
      {open && (
        <>
          <div className="pn-scrim" onClick={close} aria-hidden />
          <div ref={sheet} className="pn-sheet" role="dialog" aria-modal="true" aria-label="Every page">
            <CloseX onClose={close} />
            {groups.map((g, k) => (
              <div key={k} className="pn-group">
                {g.label && <div className="label">{g.label}</div>}
                {g.items.map((it) => link(it, "pn-link", <><span>{it.label}</span>{count(it)}</>))}
              </div>
            ))}
            {footer && <div className="pn-foot">{footer}</div>}
          </div>
        </>
      )}
    </>
  );
}
