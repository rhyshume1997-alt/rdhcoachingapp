"use client";

import { useSafeTransition } from "@/components/feedback/useSafeTransition";
import Link from "next/link";
import { useOptimistic, useState } from "react";
import { reactToRecordAction } from "@/server/actions/coach";
import type { NewRecord, ReactionKind } from "@/server/live/game";

const LABEL: Record<ReactionKind, string> = { fire: "Love this", strong_af: "Strong AF" };
const day = (iso: string, today: string) => iso === today ? "today" : new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

/**
 * New PRs on Rhys's Today. Each one waits for Rhys: a tap on Love this or Strong AF sends it to the client as
 * a note from Rhys. Nothing goes unless Rhys taps, and each PR can only be reacted to once.
 */
export function RhysRecords({ records, today }: { records: NewRecord[]; today: string }) {
  const [list, setReaction] = useOptimistic(records, (cur, r: { key: string; kind: ReactionKind }) => cur.map((x) => (keyOf(x) === r.key ? { ...x, reaction: r.kind } : x)));
  const [error, setError] = useState<string | null>(null);
  const [, start] = useSafeTransition();
  const react = (x: NewRecord, kind: ReactionKind) => start(async () => {
    setError(null);
    setReaction({ key: keyOf(x), kind });
    const r = await reactToRecordAction(x.clientId, x.exerciseId, x.day, kind);
    if (!r.ok) setError(r.error);
  });
  return (
    <>
      {error && <p className="lv-err">{error}</p>}
      {list.map((x) => (
        <div key={keyOf(x)} className="lv-row rr-row">
          <Link href={`/rhys/clients/${x.clientId}`} prefetch={false} style={{ textDecoration: "none", color: "inherit" }}>
            <div className="t">{x.name} · {x.exercise}</div>
            <div className="s"><span className="num">{x.text}</span> · {day(x.day, today)}</div>
          </Link>
          {x.reaction ? (
            <span className="lv-pill">Sent {LABEL[x.reaction]}</span>
          ) : (
            <span className="rr-btns" role="group" aria-label={`React to ${x.name}'s ${x.exercise} PR`}>
              <button className="btn btn-line" onClick={() => react(x, "fire")} aria-label="Send Love this">Love this</button>
              <button className="btn btn-line" onClick={() => react(x, "strong_af")}>Strong AF</button>
            </span>
          )}
        </div>
      ))}
    </>
  );
}

const keyOf = (x: NewRecord) => `${x.clientId}:${x.exerciseId}:${x.day}`;
