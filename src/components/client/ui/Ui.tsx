import Link from "next/link";
import type { ReactNode } from "react";
import { I } from "@/components/client/icons";
import "./ui.css";

/**
 * The client app's building blocks, so every screen reads the same way:
 * - PageHeader: one title size, a plain eyebrow (blue is for action or earned only), and on
 *   sub-pages a 44px "‹ Parent" link back.
 * - List and ListRow: rows share one hairline between them and always end with the chevron.
 * - Empty: what's missing, what happens next, and where to go.
 */

export function PageHeader({ back, eyebrow, title, lede, right }: {
  back?: { href: string; label: string };
  eyebrow?: ReactNode;
  title: ReactNode;
  lede?: ReactNode;
  right?: ReactNode;
}) {
  return (
    <header className="ui-head">
      {back && (
        <Link href={back.href} className="ui-back">
          <span aria-hidden className="ui-back-mark"><I.chevron size={16} /></span>{back.label}
        </Link>
      )}
      <div className="ui-head-row">
        <div>
          {eyebrow && <div className="label">{eyebrow}</div>}
          <h1 className="d-l ui-title">{title}</h1>
        </div>
        {right}
      </div>
      {lede && <p className="ui-lede">{lede}</p>}
    </header>
  );
}

export function List({ children, label }: { children: ReactNode; label?: string }) {
  return <div className="ui-list" role={label ? "list" : undefined} aria-label={label}>{children}</div>;
}

export function ListRow({ href, title, sub, eyebrow, trailing, onClick }: {
  href?: string;
  title: ReactNode;
  sub?: ReactNode;
  eyebrow?: ReactNode;
  /** something before the chevron, e.g. "Carry on" */
  trailing?: ReactNode;
  onClick?: () => void;
}) {
  const body = (
    <>
      <span className="ui-row-text">
        {eyebrow && <span className="ui-row-eye">{eyebrow}</span>}
        <span className="ui-row-t">{title}</span>
        {sub && <span className="ui-row-s">{sub}</span>}
      </span>
      <span className="ui-row-end">{trailing}<I.chevron /></span>
    </>
  );
  if (href) return <Link href={href} className="ui-row">{body}</Link>;
  return <button type="button" className="ui-row" onClick={onClick}>{body}</button>;
}

export function Empty({ children, link }: { children: ReactNode; link?: { href: string; label: string } }) {
  return (
    <div className="empty">
      <p>{children}</p>
      {link && <Link href={link.href} className="empty-link">{link.label} <I.chevron size={14} /></Link>}
    </div>
  );
}

const PARENTS = {
  today: { label: "Today", live: "/app", demo: "/client" },
  train: { label: "Train", live: "/app/train", demo: "/client/workout" },
  food: { label: "Food", live: "/app/food", demo: "/client/food" },
  progress: { label: "Progress", live: "/app/progress", demo: "/client/progress" },
  coach: { label: "Coach", live: "/app", demo: "/client/coach" },
} as const;

/** The way back from a sub-page to its tab, in the live app or the demo. */
export function backTo(parent: keyof typeof PARENTS, live: boolean) {
  const p = PARENTS[parent];
  return live ? { href: p.live, label: parent === "coach" ? "Today" : p.label } : { href: p.demo, label: p.label };
}
