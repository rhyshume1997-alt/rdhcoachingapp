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
      Back to {label}
    </Link>
  );
}
