"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ClientShell } from "@/components/client/ClientShell";
import { DrawnCheck } from "@/components/motion/primitives";
import { openOfflineDB, type OfflineSession } from "@/lib/offline/db";
import { performedId } from "@/domain/training/types";

/** After a session: what was logged, set by set. Only what happened, nothing invented. */
export function LiveDone({ ownerKey, names }: { ownerKey: string; names: Record<string, string> }) {
  const [s, setS] = useState<OfflineSession | null | undefined>(undefined);
  useEffect(() => {
    const id = new URLSearchParams(location.search).get("s");
    if (!id) { setS(null); return; }
    openOfflineDB(ownerKey).sessions.get(id).then((x) => setS(x ?? null));
  }, [ownerKey]);
  const done = s?.sets.filter((x) => x.completedAt && x.type !== "warmup") ?? [];
  const byEx = new Map<string, typeof done>();
  for (const x of done) byEx.set(performedId(x), [...(byEx.get(performedId(x)) ?? []), x]);
  return (
    <ClientShell active="train" hideTabs live>
      <main className="auth">
        <DrawnCheck done size={40} stroke={3.2} />
        <div><div className="label accent">Session logged</div><h1 className="d-xl">{s?.title ?? "Done"}</h1></div>
        <p>{done.length} working {done.length === 1 ? "set" : "sets"} logged. Rhys can see them once they&apos;ve sent.</p>
        {byEx.size > 0 && (
          <table className="lv-tab">
            <thead><tr><th>Exercise</th><th className="r">Sets</th></tr></thead>
            <tbody>
              {[...byEx.entries()].map(([id, sets]) => (
                <tr key={id}><td>{names[id] ?? "Exercise"}</td><td className="r num">{sets.map((x) => `${x.loadKg ?? 0}×${x.reps ?? 0}`).join(", ")}</td></tr>
              ))}
            </tbody>
          </table>
        )}
        <Link href="/app" className="btn btn-accent btn-lg btn-block" style={{ textDecoration: "none" }}>Back to today</Link>
      </main>
    </ClientShell>
  );
}
