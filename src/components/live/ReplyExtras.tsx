import { numbersLine, quote, type ReplyExtras as Extras } from "@/domain/coaching/checkin-insights";
import type { FocusView } from "@/domain/coaching/published-focus";
import { fmtDate } from "@/lib/dates";
import { MiniChart } from "./MiniChart";
import { FocusCard } from "./FocusCard";
import { LoomReply } from "./LoomReply";
import "./review.css";
import { VoicePlayer } from "./VoiceNote";

/**
 * What Rhys attached to his reply, as he sent it: a Loom video, their numbers, charts and a photo
 * pair. The client's own data only. Photos load through /api/media, which checks the photo is
 * theirs. The video loads from Loom only when they tap it.
 */
export function ReplyExtras({ x, focus, today }: { x: Extras | null | undefined; focus?: FocusView | null; today?: string }) {
  const alone = focus && today && !x?.loom ? <FocusCard f={focus} today={today} /> : null;
  if (!x || (!x.numbers && !x.charts?.length && !x.photos?.items.length && !x.voice && !x.loom)) return alone && <div className="rx">{alone}</div>;
  return (
    <div className="rx">
      {x.voice && <VoicePlayer id={x.voice.id} />}
      {x.loom && <LoomReply embed={x.loom} focus={focus} today={today} />}
      {alone}
      {x.numbers && numbersLine(x.numbers).length > 0 && (
        <section aria-label="Your numbers">
          <div className="rx-h">Your last 4 weeks, {fmtDate(x.numbers.from)} to {fmtDate(x.numbers.to)}</div>
          <ul className="rx-nums">{numbersLine(x.numbers).map((l) => <li key={l}>{l}</li>)}</ul>
          {x.numbers.lifts.risers.length > 0 && (
            <ul className="rx-risers">
              {x.numbers.lifts.risers.map((r) => <li key={r.exerciseId}><b>{r.name}</b> <span className="num">{quote(r.now)}</span>, up from <span className="num">{quote(r.was)}</span></li>)}
            </ul>
          )}
        </section>
      )}
      {!!x.charts?.length && (
        <section aria-label="Charts" className="mc-grid">{x.charts.map((c) => <MiniChart key={c.id} c={c} />)}</section>
      )}
      {!!x.photos?.items.length && (
        <section aria-label={`Your ${x.photos.slot} photos`}>
          <div className="rx-h">{x.photos.items.length > 1 ? "Then and now" : "Your photo"}, {x.photos.slot}</div>
          <div className="rx-photos">
            {x.photos.items.map((p) => (
              <figure key={p.mediaId}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/api/media/${p.mediaId}`} alt={`${x.photos!.slot} photo, check-in due ${fmtDate(p.dueOn, "year")}`} loading="lazy" />
                <figcaption className="num">{fmtDate(p.dueOn, "year")}</figcaption>
              </figure>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
