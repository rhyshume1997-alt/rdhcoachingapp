import type { CheckinRow } from "@/server/live/coach";
import { numberChange, previousLabel } from "@/domain/coaching/checkin-review";
import { fmtDate } from "@/lib/dates";
import { ReplyBox } from "./RhysForms";
import { ReviewPanel } from "./ReviewPanel";
import { ReplyExtras } from "./ReplyExtras";
import type { CheckinReview } from "@/server/live/review";

const val = (v: unknown) => (v == null || v === "" ? "–" : typeof v === "object" ? JSON.stringify(v) : String(v));

/** "(−0.4 vs last week)", from the client's previous check-in. Nothing if there wasn't one. */
function Change({ c, id, unit }: { c: CheckinRow; id: string; unit?: string }) {
  if (!c.prevAnswers || !c.prevDueOn) return null;
  const d = numberChange(c.answers[id], c.prevAnswers[id]);
  if (!d) return null;
  const when = previousLabel(c.dueOn, c.prevDueOn) ?? fmtDate(c.prevDueOn);
  return <span className="ck-delta num">({d === "same" ? `same as ${when}` : `${d}${unit ? ` ${unit}` : ""} vs ${when}`})</span>;
}

function Body({ c, review }: { c: CheckinRow; review?: CheckinReview | null }) {
  const questions = c.template.sections.flatMap((s) => s.questions);
  return (
    <>
      <dl className="lv-qa">
        {questions.map((q) => (
          <div key={q.id} style={{ display: "contents" }}>
            <dt>{q.label}</dt>
            <dd>
              {val(c.answers[q.id])}{q.kind === "number" && q.unit && c.answers[q.id] != null && c.answers[q.id] !== "" ? ` ${q.unit}` : ""}
              {q.kind === "number" && <Change c={c} id={q.id} unit={q.unit} />}
            </dd>
          </div>
        ))}
      </dl>
      {c.photos.length > 0 && (
        <div className="lv-photos">
          {c.photos.map((p) => (
            // eslint-disable-next-line @next/next/no-img-element
            <a key={p.id} href={`/api/media/${p.id}`} target="_blank" rel="noopener noreferrer"><img src={`/api/media/${p.id}`} alt={`${p.slot} photo`} loading="lazy" /></a>
          ))}
        </div>
      )}
      {review && c.reply == null && <ReviewPanel r={review.review} name={c.clientName} offPlan={review.offPlan} />}
      <div style={{ marginTop: 12 }}>
        <ReplyBox checkinId={c.id} clientId={c.clientId} name={c.clientName} initial={c.reply}
          attach={review && c.reply == null ? { thisId: c.id, charts: review.review.charts.map((x) => ({ id: x.id, label: x.label, weight: x.weight })), photoSets: review.photoSets } : undefined} />
      </div>
      {c.reply != null && c.extras && <div className="ck-sent"><div className="t-xs dim">Sent with the reply</div><ReplyExtras x={c.extras} /></div>}
    </>
  );
}

const Chevron = () => <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden><path d="M6 3.5 10.5 8 6 12.5" strokeLinecap="round" strokeLinejoin="round" /></svg>;

/**
 * One check-in as Rhys reads it: answers against the questions they were asked, the change in
 * number answers since last time, photos, and the reply. Folded to one line when it's not the one
 * to deal with now; it opens on click.
 */
export function CheckinView({ c, showName = false, folded = false, review }: { c: CheckinRow; showName?: boolean; folded?: boolean; review?: CheckinReview | null }) {
  const title = `${showName ? `${c.clientFullName} · ` : ""}Due ${fmtDate(c.dueOn, "day")}`;
  const meta = `Sent ${fmtDate(c.submittedAt, "day")}${c.reviewedAt ? ` · replied ${fmtDate(c.reviewedAt, "day")}` : ""}`;
  if (folded) {
    return (
      <details id={`ck-${c.id}`} className="ck ck-fold">
        <summary><Chevron /><span><b>{title}</b>{c.reply == null && <span className="chip accent" style={{ marginLeft: 8 }}>Waiting</span>}{c.extras?.loom && <span className="chip" style={{ marginLeft: 8 }}>Video</span>}</span><span className="s">{meta}</span></summary>
        <div className="ck-body"><Body c={c} /></div>
      </details>
    );
  }
  return (
    <div id={`ck-${c.id}`} className="ck lv-card">
      <div className="ck-h"><b>{title}{c.extras?.loom && <span className="chip" style={{ marginLeft: 8 }}>Video</span>}</b><span className="t-xs dim">{meta}</span></div>
      <Body c={c} review={review} />
    </div>
  );
}
