import Link from "next/link";
import "./nav.css";

/**
 * The way back from a sub-page: "‹ Parent", 44px tall, top left, the same everywhere (client
 * sub-pages through PageHeader, Rhys's client and setup sub-pages through PageHead). The sweep
 * (e2e/sweep.spec.ts) looks for data-back on every page that isn't a tab or the rail's own.
 */
export function BackLink({ href, label, className = "" }: { href: string; label: string; className?: string }) {
  return (
    <Link href={href} className={`ui-back ${className}`.trim()} data-back="">
      <span aria-hidden className="ui-back-mark">
        <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="square"><path d="M15 5l-7 7 7 7" /></svg>
      </span>
      {label}
    </Link>
  );
}
