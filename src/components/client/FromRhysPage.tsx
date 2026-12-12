"use client";

import Link from "next/link";
import { MORE } from "./MorePage";
import { ProtoBar } from "./ClientShell";
import { FromRhysView } from "./FromRhysView";
import { forClient } from "@/domain/coaching/broadcasts";
import { DEMO_CLIENT_ID, useCoachSetup } from "@/prototype/setup-store";
import { demoPdfSize, openPdf, useFromRhys, useReadIds } from "@/prototype/from-rhys-store";

export { fmtDay } from "./FromRhysView";

/** The demo's From Rhys page: the shared view over the localStorage store. */
export function FromRhysPage({ open }: { open?: string }) {
  const [data, , hydrated] = useFromRhys();
  const [setup] = useCoachSetup();
  const [readIds, setRead] = useReadIds();
  const mine = forClient(data, DEMO_CLIENT_ID, setup.clientTier[DEMO_CLIENT_ID]);
  return (
    <FromRhysView
      {...mine} read={readIds} hydrated={hydrated} initialOpen={open}
      onSeen={(s) => setRead((r) => [...new Set([...r, ...s.announcements, ...s.wins])])}
      openFile={(f, w) => openPdf(f.id, w)} sizeOf={(f) => demoPdfSize(f.id)}
      protoBar={<ProtoBar items={[{ href: "/client", label: "← Today" }, { href: "/client/progress", label: "Progress" }, { href: "/coach/updates", label: "Rhys sends one →" }]} />}
      extra={
        <section className="section" aria-label="With Rhys" style={{ paddingBottom: 18 }}>
          <div className="mo-grid">
            {MORE.filter((m) => m.group === "coaching" && m.href !== "/client/coach").map((m) => (
              <Link key={m.href} href={m.href} className="mo-tile"><b>{m.title}</b><span>{m.sub}</span></Link>
            ))}
          </div>
          <Link href="/client/more" className="xx-link" style={{ display: "inline-flex", alignItems: "center", marginTop: 6 }}>Everything else</Link>
        </section>
      }
    />
  );
}
