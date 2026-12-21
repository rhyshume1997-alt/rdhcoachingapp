"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useIdleAssets } from "./useIdleAssets";
import { LinkPending } from "./LinkPending";

/** The tab strip under a client's name: the overview, then their programme, meal plan and roadmap. */
export function ClientTabs({ id, name }: { id: string; name: string }) {
  const path = usePathname();
  const base = `/rhys/clients/${id}`;
  useIdleAssets("panels");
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

export function ViewLink({id}:{id:string}) {
  const base=`/rhys/clients/${id}`;
  const preview=usePathname()===base+"/view";
  return <Link className="btn btn-line" href={preview?base:base+"/view"}>{preview?"Exit view":"Client view"}<LinkPending/></Link>;
}
