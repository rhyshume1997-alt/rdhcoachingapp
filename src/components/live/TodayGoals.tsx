"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { SubmitButton, useSubmitState } from "@/components/feedback/Submit";
import { useToast } from "@/components/feedback/Toast";
import { agreeGoalAction } from "@/server/actions/coach";

/**
 * A goal a client has suggested, on Rhys's Today: "Agree it" in one tap, or open Goals to change
 * it or add a note. The server checks it's Rhys's client and still waiting (agreeGoal, under RLS).
 */
export function TodayGoalRow({ g }: { g: { id: string; name: string; title: string } }) {
  const router = useRouter();
  const toast = useToast();
  const sub = useSubmitState();
  const first = g.name.trim().split(/\s+/)[0] ?? g.name;
  return (
    <div className="lv-row">
      <Link href="/rhys/goals" className="lv-row-main"><div className="t">{g.name}</div><div className="s">{g.title}</div></Link>
      <span className="rr-btns">
        <Link href="/rhys/goals" className="btn btn-ghost btn-sm">Have a look</Link>
        <SubmitButton type="button" className="btn btn-line btn-sm" phase={sub.phase} busyLabel="Agreeing…" doneLabel="Agreed"
          onClick={() => void sub.run(async () => {
            const r = await agreeGoalAction(g.id, "");
            if (r.ok) { toast({ title: "Agreed", body: `${first} sees it on their goals.` }); router.refresh(); }
            else toast({ title: "Couldn't agree it", body: r.error, tone: "problem" });
            return r;
          })}>Agree it</SubmitButton>
      </span>
    </div>
  );
}
