"use client";

import { useState } from "react";
import { motion } from "motion/react";
import { useRouter } from "next/navigation";
import { useSafeTransition } from "@/components/feedback/useSafeTransition";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { useToast } from "@/components/feedback/Toast";
import { spring } from "@/lib/motion/tokens";
import {
  checkinsNeeded, RULE_LIMITS, rulesProblem,
  type AdherencePicks, type LadderRules, type LadderSettings,
} from "@/domain/coaching/tier-ladder";
import type { Question } from "@/domain/coaching/plans";
import { moveTierAction, saveLadderAction, seenMovesUpAction, setUnderstandsAction } from "@/server/actions/ladder";
import "./questions.css";
import "./ladder.css";

/* ------------------------------ Rhys: the Moving up page ------------------------------ */

type Tier = { id: string; name: string; daily: Question[]; checkin: Question[]; picks: AdherencePicks };

function Num({ k, rules, set }: { k: keyof LadderRules; rules: LadderRules; set: (k: keyof LadderRules, v: number) => void }) {
  const lim = RULE_LIMITS[k];
  return (
    <input className="num ld-num" inputMode="numeric" aria-label={lim.label} value={Number.isFinite(rules[k]) ? rules[k] : ""}
      onChange={(e) => set(k, e.target.value === "" ? Number.NaN : Number(e.target.value.replace(/\D/g, "")))} />
  );
}

const optionsText = (q: Question) => (q.kind === "scale" ? `1 to 10${q.low || q.high ? `, ${q.low ?? "1"} to ${q.high ?? "10"}` : ""}` : (q.options ?? []).join(" / "));

/** Rhys's numbers, his adherence questions per tier, and the switch. Saved in one go. */
export function LadderSettingsEditor({ initial, tiers }: { initial: LadderSettings; tiers: Tier[] }) {
  const { emit, reduced } = useFeedback();
  const toast = useToast();
  const [on, setOn] = useState(initial.on);
  const [rules, setRules] = useState<LadderRules>(initial.rules);
  const [picks, setPicks] = useState<Record<string, AdherencePicks>>(() => Object.fromEntries(tiers.map((t) => [t.id, t.picks])));
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useSafeTransition();
  const set = (k: keyof LadderRules, v: number) => { setRules((r) => ({ ...r, [k]: v })); setError(null); };
  const toggle = (tier: string, part: keyof AdherencePicks, id: string, yes: boolean) => {
    emit("selection");
    setPicks((p) => {
      const cur = p[tier] ?? { daily: [], checkin: [] };
      const list = yes ? [...new Set([...cur[part], id])] : cur[part].filter((x) => x !== id);
      return { ...p, [tier]: { ...cur, [part]: list } };
    });
  };
  const save = () => {
    const bad = rulesProblem(rules);
    if (bad) { emit("warning"); setError(bad); return; }
    start(async () => {
      const r = await saveLadderAction({ on, rules, picks });
      if (!r.ok) { emit("warning"); setError(r.error); return; }
      emit("confirm");
      toast({ title: "Saved", body: on ? "The next daily check uses these." : "Nobody moves up on their own. You can still move people by hand." });
    });
  };
  const need = Number.isInteger(rules.checkinsPct) && Number.isInteger(rules.checkinsOf) ? checkinsNeeded(rules) : null;

  return (
    <div className="ld">
      <div className="qe-switch" style={{ marginTop: 0 }}>
        <button role="switch" aria-checked={on} aria-label="Move people up on their own" onClick={() => { emit("selection"); setOn(!on); }} disabled={pending}>
          <motion.span initial={false} animate={{ x: on ? 18 : 0 }} transition={reduced ? { duration: 0 } : spring.press} />
        </button>
        <span>
          <b>Move people up on their own</b>
          <span className="t-xs muted">Once a day, anyone who meets every rule below moves up one tier and you get a note. Switched off, nobody moves unless you do it on their page.</span>
        </span>
      </div>

      <h2 className="d-s ld-h">The rules</h2>
      <p className="lv-lead" style={{ marginTop: 0 }}>All of them have to pass. Nothing counts from before someone joined the app or reached the tier they&apos;re on.</p>
      <ol className="ld-rules">
        <li><span>At least <Num k="weeksOnTier" rules={rules} set={set} /> weeks on the tier they&apos;re on.</span></li>
        <li>
          <span>At least <Num k="checkinsPct" rules={rules} set={set} />% of the last <Num k="checkinsOf" rules={rules} set={set} /> check-ins sent on or before check-in day.</span>
          {need != null && <span className="ld-hint">That&apos;s {need} of the last {rules.checkinsOf}.</span>}
        </li>
        <li>
          <span>At least <Num k="sessionsPct" rules={rules} set={set} />% of planned sessions done over the last <Num k="sessionsWeeks" rules={rules} set={set} /> full weeks.</span>
          <span className="ld-hint">Each week counts up to what&apos;s planned. Extra sessions don&apos;t count.</span>
        </li>
        <li><span>At least <Num k="habitsPct" rules={rules} set={set} />% of habit days ticked over the last <Num k="habitsWeeks" rules={rules} set={set} /> full weeks.</span></li>
        <li>
          <span>Adherence of <Num k="adherencePct" rules={rules} set={set} />% or more over the last <Num k="adherenceWeeks" rules={rules} set={set} /> full weeks.</span>
          <span className="ld-hint">From the questions you pick below and food targets hit. Each part only counts when there&apos;s something logged for it. With nothing to go on, this rule&apos;s left out.</span>
        </li>
        <li>
          <span>You&apos;ve ticked &quot;Understands this level&quot; on their page.</span>
          <span className="ld-hint">It comes off when they change tier.</span>
        </li>
      </ol>

      <h2 className="d-s ld-h">Adherence questions</h2>
      <p className="lv-lead" style={{ marginTop: 0 }}>
        Pick the questions that say how close someone stuck to the plan. A choice scores by its place in the list, so the first option is 100% and the last is 0%. A 1 to 10 scale scores by where the answer sits.
        Food targets hit counts for anyone with food targets who logs their protein, carbs and fat.
      </p>
      <div className="ld-tiers">
        {tiers.map((t, i) => {
          const p = picks[t.id] ?? { daily: [], checkin: [] };
          const none = !t.daily.length && !t.checkin.length;
          return (
            <fieldset key={t.id} className="ld-tier">
              <legend><span className="num ld-step">{i + 1}</span> {t.name}</legend>
              {none && <p className="t-xs dim" style={{ margin: "4px 0 0" }}>No choice or 1 to 10 questions on this tier&apos;s check-in or daily questions yet.</p>}
              {([["daily", "Daily questions", t.daily], ["checkin", "Check-in", t.checkin]] as const).map(([part, label, qs]) => qs.length > 0 && (
                <div key={part} className="ld-part">
                  <div className="label">{label}</div>
                  {qs.map((q) => (
                    <label key={q.id} className="lv-check ld-q">
                      <input type="checkbox" checked={p[part].includes(q.id)} onChange={(e) => toggle(t.id, part, q.id, e.target.checked)} />
                      <span><span>{q.label}</span> <span className="t-xs dim">{optionsText(q)}</span></span>
                    </label>
                  ))}
                </div>
              ))}
            </fieldset>
          );
        })}
      </div>

      <div className="lv-acts ld-save">
        <button className="btn btn-accent" disabled={pending} onClick={save}>Save</button>
        {error && <span className="lv-msg err" role="alert">{error}</span>}
      </div>
    </div>
  );
}

/* ------------------------------ Rhys: a client's page ------------------------------ */

/** "Understands this level". Until it's ticked they can't move up. */
export function UnderstandsTick({ clientId, name, initial, tier }: { clientId: string; name: string; initial: boolean; tier: string }) {
  const { emit } = useFeedback();
  const toast = useToast();
  const [on, setOn] = useState(initial);
  const [pending, start] = useSafeTransition();
  return (
    <label className="lv-check ld-tick">
      <input type="checkbox" checked={on} disabled={pending} onChange={(e) => {
        const next = e.target.checked;
        emit("selection");
        setOn(next);
        start(async () => {
          const r = await setUnderstandsAction(clientId, next).catch(() => ({ ok: false }));
          if (!r.ok) { setOn(!next); toast({ title: "That didn't save", body: "Try again.", tone: "problem" }); return; }
          toast({ title: next ? "Ticked" : "Tick taken off", body: next ? `${name} understands ${tier}.` : `${name} can't move up until it's ticked again.` });
        });
      }} />
      Understands this level
    </label>
  );
}

/** Move up and Move down: one tier at a time, logged as yours. */
export function MoveButtons({ clientId, name, up, down }: { clientId: string; name: string; up: string | null; down: string | null }) {
  const { emit } = useFeedback();
  const toast = useToast();
  const router = useRouter();
  const [pending, start] = useSafeTransition();
  const go = (dir: 1 | -1) => {
    emit("confirm");
    start(async () => {
      const r = await moveTierAction(clientId, dir).catch(() => ({ ok: false as const, error: "That didn't go. Try again." }));
      if (!r.ok) { emit("warning"); toast({ title: "Not moved", body: r.error, tone: "problem" }); return; }
      toast({ title: "Moved", body: `${name}'s on ${r.tier} now. Their check-in and habits change with it.` });
      router.refresh();
    });
  };
  return (
    <div className="lv-acts">
      <button type="button" className="btn btn-line btn-sm" disabled={pending || !up} onClick={() => go(1)}>{up ? `Move up to ${up}` : "Move up"}</button>
      <button type="button" className="btn btn-ghost btn-sm" disabled={pending || !down} onClick={() => go(-1)}>{down ? `Move down to ${down}` : "Move down"}</button>
    </div>
  );
}

/* ------------------------------ Rhys's Today ------------------------------ */

export function MovedUpGotIt({ ids }: { ids: string[] }) {
  const { emit } = useFeedback();
  const toast = useToast();
  const [pending, start] = useSafeTransition();
  return (
    <button type="button" className="btn btn-ghost btn-sm" disabled={pending} onClick={() => {
      emit("selection");
      start(async () => {
        const r = await seenMovesUpAction(ids).catch(() => ({ ok: false }));
        if (!r.ok) toast({ title: "That didn't go", body: "Try again.", tone: "problem" });
      });
    }}>Got it</button>
  );
}
