"use client";

import Link from "next/link";
import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { LinkPending } from "./LinkPending";

/** The tab strip under a client's name: the overview, then their programme, meal plan and roadmap. */
export function ClientTabs({ id, name }: { id: string; name: string }) {
  const path = usePathname();
  const base = `/rhys/clients/${id}`;
  const inOverview = path === base;
  useEffect(() => {
    // Fetch small stylesheets only. The client data stays fresh on each visit.
    if (inOverview || !navigator.onLine || document.hidden) return;
    const connection = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
    if (connection?.saveData || connection?.effectiveType?.includes("2g")) return;
    const warm = () => { void import("./overview-styles").catch(() => {}); };
    if (window.requestIdleCallback) {
      const task = window.requestIdleCallback(warm);
      return () => window.cancelIdleCallback(task);
    }
    const timer = window.setTimeout(warm, 300);
    return () => window.clearTimeout(timer);
  }, [inOverview]);
  const tabs = [
    { label: "Overview", href: base },
    { label: "Programme", href: `${base}/programme` },
    { label: "Meal plan", href: `${base}/meals` },
    { label: "Roadmap", href: `${base}/roadmap` },
  ];
  return (
    <nav className="cs-tabs" aria-label={`${name}'s pages`}>
      {tabs.map((t) => <Link key={t.href} href={t.href} aria-current={path === t.href ? "page" : undefined}>{t.label}<LinkPending /></Link>)}
    </nav>
  );
}
