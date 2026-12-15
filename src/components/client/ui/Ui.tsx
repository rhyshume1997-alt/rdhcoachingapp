import Link from "next/link";
import type { ReactNode } from "react";
import { I } from "@/components/client/icons";
import { BackLink } from "@/components/ui/BackLink";
import { Drawing, type DrawingName } from "@/components/brand/Drawing";
import { Scene, type SceneName } from "@/components/brand/Scene";
import "./ui.css";

/**
 * The client app's building blocks, so every screen reads the same way:
 * - PageHeader: one title size, a plain eyebrow (blue is for action or earned only), and on
 *   sub-pages a 44px "‹ Parent" link back.
 * - List and ListRow: rows share one hairline between them and always end with the chevron.
 * - Empty: what's missing, what happens next, and where to go. On the screens that are wholly
 *   empty it can carry a line drawing above the words (`drawing`).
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
      {back && <BackLink href={back.href} label={back.label} />}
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

export function ListRow({ href, title, sub, eyebrow, trailing, onClick, icon: Icon }: {
  href?: string;
  /** a place to go (More's rows): an icon before the words */
  icon?: (p: { size?: number }) => ReactNode;
  title: ReactNode;
  sub?: ReactNode;
  eyebrow?: ReactNode;
  /** something before the chevron, e.g. "Carry on" */
  trailing?: ReactNode;
  onClick?: () => void;
}) {
  const body = (
    <>
      {Icon && <span className="ui-row-ico" aria-hidden><Icon size={24} /></span>}
      <span className="ui-row-text">
        {eyebrow && <span className="ui-row-eye">{eyebrow}</span>}
        <span className="ui-row-t">{title}</span>
        {sub && <span className="ui-row-s">{sub}</span>}
      </span>
      <span className="ui-row-end">{trailing}<I.chevron /></span>
    </>
  );
  const cls = Icon ? "ui-row ui-row-i" : "ui-row";
  if (href) return <Link href={href} className={cls}>{body}</Link>;
  return <button type="button" className={cls} onClick={onClick}>{body}</button>;
}

export function Empty({ children, link, drawing, scene }: { children: ReactNode; link?: { href: string; label: string }; drawing?: DrawingName; scene?: SceneName }) {
  return (
    <div className="empty" data-drawn={drawing || scene ? "" : undefined}>
      {scene ? <Scene name={scene} /> : drawing && <Drawing name={drawing} size={96} />}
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
  more: { label: "More", live: "/app/more", demo: "/client/more" },
} as const;

/** The way back from a sub-page to its tab, in the live app or the demo. */
export function backTo(parent: keyof typeof PARENTS, live: boolean) {
  const p = PARENTS[parent];
  return { href: live ? p.live : p.demo, label: p.label };
}
