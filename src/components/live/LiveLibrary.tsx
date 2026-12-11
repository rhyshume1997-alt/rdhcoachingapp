"use client";

import { AnimatePresence, motion } from "motion/react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import Link from "next/link";
import { CoachLibraryView } from "@/components/coach/CoachLibraryView";
import { PageHead, SETUP } from "./PageHead";
import { BACK_TO_SETUP } from "./setup-pages";
import { spring } from "@/lib/motion/tokens";
import { saveContentAction, setContentLiveAction } from "@/server/actions/coach";
import type { CoachLibrary } from "@/server/live/library";

/** Rhys's live library. Postgres decides which clients see each item. */
export function LiveLibrary({ lib }: { lib: CoachLibrary }) {
  const router = useRouter();
  const [toast, setToast] = useState<string | null>(null);
  const flash = (t: string) => { setToast(t); setTimeout(() => setToast((v) => (v === t ? null : v)), 2600); };
  return (
    <div className="cs cu au cg">
      <CoachLibraryView
        items={lib.items} tiers={lib.tiers} today={lib.today} flash={flash}
        onSave={async (item, publish) => { const r = await saveContentAction(item, publish); router.refresh(); return r.ok ? null : r.error; }}
        onToggle={async (item) => { const r = await setContentLiveAction(item.id, !item.published); router.refresh(); return r.ok ? null : r.error; }}
        head={(add) => (
          <PageHead back={BACK_TO_SETUP} eyebrow={SETUP} title="Library" action={add}
            sub={<>What clients can read and watch. Each tier only sees what you aim at it. PDFs go in <Link href="/rhys/updates">Announcements</Link>, and exercise demos on each <Link href="/rhys/exercises">exercise</Link>.</>} />
        )}
      />
      <AnimatePresence>
        {toast && <motion.div className="cs-toast" role="status" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 8 }} transition={spring.snap}>{toast}</motion.div>}
      </AnimatePresence>
    </div>
  );
}
