import Link from "next/link";
import { fmtDate } from "@/lib/dates";
import type { Who } from "@/server/db";
import { clientLadder } from "@/server/live/ladder";
import { MoveButtons, UnderstandsTick } from "./LadderButtons";
import "./ladder.css";

const TAG = { pass: "Met", fail: "Not yet", skip: "Not counted" } as const;

/**
 * Moving up, on a client's page: their tier, each rule as it stands today (worked out fresh), the
 * "Understands this level" tick, and Move up / Move down. Only Rhys sees any of it.
 */
export async function LadderSection({ coach, clientId, name }: { coach: Who; clientId: string; name: string }) {
  const l = await clientLadder(coach, clientId);
  if (!l) return null;
  const s = l.status;
  return (
    <section className="lv-sec" aria-label="Moving up" id="moving-up">
      <h2 className="d-s">Moving up</h2>
      {l.tier ? (
        <div className="ld-now">
          <b>{l.tier.name}</b>
          <span className="t-xs dim">since {fmtDate(l.since, "year")}{l.next ? ` · next is ${l.next.name}` : " · the top tier"}</span>
        </div>
      ) : <p className="sub" style={{ margin: 0 }}>Not on a tier yet. Pick one under Settings below.</p>}

      {s.rules.length > 0 && (
        <ul className="ld-list" aria-label="The rules today">
          {s.rules.map((r) => (
            <li key={r.id} data-rule={r.id} data-state={r.state}>
              <span className={`ld-tag ${r.state}`}>{TAG[r.state]}</span>
              <span>{r.text}{r.more && <span className="more">{r.more}</span>}</span>
            </li>
          ))}
        </ul>
      )}

      <p className="ld-verdict" data-testid="ladder-verdict">
        {s.blocked ? `${s.blocked} The app won't move them up.`
          : s.ready ? (l.on ? `Ready. The next daily check moves ${name} up to ${l.next!.name}.` : `Ready, but moving up on their own is switched off.`)
            : l.on ? `Not ready yet. Once every rule's met, the app moves ${name} up and tells you.` : "Moving up on their own is switched off."}
        {" "}<Link className="lv-link" href="/rhys/moving-up">Change the rules</Link>
      </p>

      {l.tier && <UnderstandsTick key={`${l.tier.id}-${l.understands}`} clientId={clientId} name={name} initial={l.understands} tier={l.tier.name} />}
      {l.tier && <div className="ld-acts"><MoveButtons clientId={clientId} name={name} up={l.next?.name ?? null} down={l.prev?.name ?? null} /></div>}

      {l.moves.length > 0 && (
        <ul className="ld-log" aria-label="Tier changes">
          {l.moves.map((m) => {
            const line = `${fmtDate(m.at, "year")} · ${m.fromName ? `${m.fromName} to ${m.toName}` : `put on ${m.toName}`}, ${m.how === "auto" ? "moved up by the app" : "by you"}.`;
            return (
              <li key={m.id}>
                {m.reasons.length ? <details><summary>{line}</summary><ul>{m.reasons.map((x) => <li key={x}>{x}</li>)}</ul></details> : line}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
