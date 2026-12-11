"use client";

import { useSafeTransition } from "@/components/feedback/useSafeTransition";
import { CloseX, useDismiss } from "@/components/ui/Dismiss";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import "@/components/coach/copy.css";
import { Pressable } from "@/components/motion/primitives";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { useToast } from "@/components/feedback/Toast";
import { duration, ease, spring } from "@/lib/motion/tokens";
import { applyToClientsAction } from "@/server/actions/questions";
import type { ApplyRow } from "@/server/live/questions";

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * Copies this client's own check-in and habit changes to other clients Rhys ticks. It shows what
 * happens to each first, and it's all or none: if one wouldn't work, nobody's changes.
 */
export function ApplyToClients({ clientId, name, others, hasChanges }: {
  clientId: string; name: string; others: { id: string; name: string; tierName: string | null }[]; hasChanges: boolean;
}) {
  const { emit } = useFeedback();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  useDismiss(open, () => close());
  const [tier, setTier] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [rows, setRows] = useState<ApplyRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useSafeTransition();
  const first = name.split(" ")[0] ?? name;
  const tiers = [...new Set(others.map((o) => o.tierName ?? "No tier"))].sort();
  const shown = others.filter((o) => !tier || (o.tierName ?? "No tier") === tier);
  const allShown = shown.length > 0 && shown.every((o) => picked.includes(o.id));

  if (others.length === 0) return null;

  const close = () => { setOpen(false); setPicked([]); setRows(null); setError(null); setTier(""); };
  const toggle = (id: string) => { emit("selection"); setRows(null); setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id])); };

  const preview = () => {
    setError(null);
    start(async () => {
      const r = await applyToClientsAction(clientId, picked, false);
      if (!r.ok) { emit("warning"); setError(r.error); return; }
      emit("selection");
      setRows(r.rows);
    });
  };
  const apply = () => {
    setError(null);
    start(async () => {
      const r = await applyToClientsAction(clientId, picked, true);
      if (!r.ok) { emit("warning"); setError(r.error); return; }
      emit("success");
      toast({ title: `${first}'s changes copied to ${plural(r.rows.length, "client")}`, body: "They get them from their next check-in and on Today." });
      close();
    });
  };
  const blocked = rows?.some((r) => r.problem);

  return (
    <>
      <div className="lv-acts" style={{ marginTop: 12 }}>
        <button className="btn btn-line" onClick={() => { setOpen(true); emit("selection"); }} disabled={!hasChanges}>Apply these changes to other clients…</button>
        {!hasChanges && <span className="t-xs dim">Save some changes for {first} first.</span>}
      </div>
      <AnimatePresence>
        {open && (
          <>
            <motion.div className="cs-scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: duration.fast, ease: ease.out } }} onClick={close} />
            <motion.div className="ct-modal" role="dialog" aria-modal="true" aria-label="Apply to other clients"
              initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 12, transition: { duration: duration.fast, ease: ease.out } }} transition={spring.snap}>
              <CloseX onClose={close} />
              <div className="label accent">{first}&apos;s check-in and habits</div>
              <h2 className="d-m" style={{ margin: "6px 0 6px" }}>Apply to other clients</h2>
              <p className="t-s muted" style={{ margin: "0 0 12px" }}>
                Copies what you&apos;ve hidden, reworded and added for {first}, in their check-in and habits. It replaces any changes the people you tick already have. Anything that isn&apos;t on their tier is left out.
              </p>
              {!rows ? (
                <>
                  <div className="ct-filter">
                    <label className="ct-all">
                      <input type="checkbox" checked={allShown} onChange={() => { emit("selection"); setRows(null); setPicked((p) => (allShown ? p.filter((id) => !shown.some((o) => o.id === id)) : [...new Set([...p, ...shown.map((o) => o.id)])])); }} />
                      <span>Select all{tier ? ` on ${tier}` : ""}</span>
                    </label>
                    {tiers.length > 1 && (
                      <select value={tier} onChange={(e) => setTier(e.target.value)} aria-label="Tier">
                        <option value="">All tiers</option>
                        {tiers.map((t) => <option key={t} value={t}>{t}</option>)}
                      </select>
                    )}
                  </div>
                  <ul className="ct-list">
                    {shown.map((o) => (
                      <li key={o.id}>
                        <label>
                          <input type="checkbox" checked={picked.includes(o.id)} onChange={() => toggle(o.id)} aria-label={o.name} />
                          <span className="ct-name">{o.name}</span>
                          <span className="t-xs dim">{o.tierName ?? "No tier"}</span>
                        </label>
                      </li>
                    ))}
                  </ul>
                </>
              ) : (
                <ul className="ct-list" aria-label="What happens">
                  {rows.map((r) => (
                    <li key={r.id}>
                      <div className="ct-pv">
                        <span className="ct-name">{r.name}</span>
                        <span className="t-xs dim">{r.tierName ?? "No tier"}</span>
                        <span className={`ct-chg ${r.problem ? "bad" : ""}`}>
                          {r.problem ?? ([
                            r.replaces && "Replaces their own changes",
                            r.dropped > 0 && `${plural(r.dropped, "change")} ${r.dropped === 1 ? "isn't" : "aren't"} on their tier, so ${r.dropped === 1 ? "it's" : "they're"} left out`,
                          ].filter(Boolean).join(". ") || "Gets the same as " + first)}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              {blocked && <p className="t-s" style={{ color: "var(--attention)", margin: "12px 0 0" }}>It&apos;s all or none, so nobody changes until that&apos;s sorted. Untick them, or change {first}&apos;s first.</p>}
              {error && <p className="lv-msg err" role="alert">{error}</p>}
              <div className="cs-modal-go">
                <button className="btn btn-line" onClick={rows ? () => setRows(null) : close}>Back</button>
                {!rows ? (
                  <Pressable className="btn btn-accent" feedback={null} onClick={preview} disabled={pending || picked.length === 0}>{pending ? "Checking…" : `Check ${plural(picked.length, "client")}`}</Pressable>
                ) : (
                  <Pressable className="btn btn-accent" feedback={null} onClick={apply} disabled={pending || !!blocked}>{pending ? "Applying…" : `Apply to ${plural(rows.length, "client")}`}</Pressable>
                )}
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </>
  );
}
