import Link from "next/link";
import type { CheckinRow } from "@/server/live/coach";
import { previousLabel } from "@/domain/coaching/checkin-review";
import { answerRows, type AnswerRow, type Snippet, type WeekNumbers } from "@/domain/coaching/review";
import { fmtDate } from "@/lib/dates";
import { ReplyBox } from "./RhysForms";
import { ReviewPanel } from "./ReviewPanel";
import { ReplyExtras } from "./ReplyExtras";
import type { CheckinReview } from "@/server/live/review";

const val = (v: unknown) => (v == null || v === "" ? "–" : typeof v === "object" ? JSON.stringify(v) : String(v));
export const withUnit = (r: AnswerRow, v: unknown) => `${val(v)}${r.kind === "number" && r.unit && v != null && v !== "" ? ` ${r.unit}` : ""}`;
const pct = (a: number, b: number) => Math.round((a / b) * 100);
const slotWord = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "(−0.4 kg vs last week)", from the client's previous check-in. Nothing if there wasn't one. */
function Change({ r, when }: { r: AnswerRow; when: string }) {
  if (!r.change) return null;
  return <span className="ck-delta num">({r.change === "same" ? `same as ${when}` : `${r.change}${r.unit ? ` ${r.unit}` : ""} vs ${when}`})</span>;
}

/**
 * The numbers for the week the check-in covers, from what they logged. Plain numbers only: no
 * colours for good or bad, nothing said about them.
 */
function WeekStrip({ w, clientId }: { w: WeekNumbers; clientId: string }) {
  const items: { k: string; v: string; s?: string }[] = [];
  if (w.weighIn) {
    items.push({
      k: "Weigh-in",
      v: w.weighIn.avgKg != null ? `${w.weighIn.avgKg} kg` : "–",
      s: w.weighIn.avgKg != null ? `avg of ${w.weighIn.logged}${w.weighIn.prevAvgKg != null ? `, week before ${w.weighIn.prevAvgKg}` : ""}` : "none logged",
    });
  }
  items.push(w.sessions ? { k: "Sessions", v: `${w.sessions.done} of ${w.sessions.planned}`, s: "planned" } : { k: "Sessions", v: "–", s: w.days < 7 ? "part week" : "none planned" });
  items.push(w.habits ? { k: "Habits", v: `${pct(w.habits.done, w.habits.due)}%`, s: `${w.habits.done} of ${w.habits.due} ticked` } : { k: "Habits", v: "–", s: "none set" });
  if (w.food) items.push({ k: "On food numbers", v: `${w.food.on} of ${w.days}`, s: `days, ${w.food.logged} logged` });
  if (w.steps) items.push({ k: "Steps", v: w.steps.avg != null ? w.steps.avg.toLocaleString("en-GB") : "–", s: w.steps.avg != null ? `a day, ${w.steps.logged} logged` : "none logged" });
  return (
    <div className="ck-strip" role="group" aria-label="Their week">
      <span className="ck-wk t-xs dim num">{fmtDate(w.from)} to {fmtDate(w.to)}</span>
      {items.map((x) => (
        <span key={x.k} className="ck-n"><span className="l">{x.k}</span><b className="num">{x.v}</b>{x.s && <span className="s">{x.s}</span>}</span>
      ))}
      <span className="ck-go">
        <Link className="lv-link" prefetch={false} href={`/rhys/clients/${clientId}#food`}>Food targets</Link>
        <Link className="lv-link" prefetch={false} href={`/rhys/clients/${clientId}/programme`}>Programme</Link>
      </span>
    </div>
  );
}

// eslint-disable-next-line @next/next/no-img-element
const Pic = ({ id, alt }: { id: string; alt: string }) => <a href={`/api/media/${id}`} target="_blank" rel="noopener noreferrer"><img src={`/api/media/${id}`} alt={alt} loading="lazy" /></a>;

/** This week's photos, each beside last week's in the same pose when there is one. */
export function Photos({ c, when }: { c: CheckinRow; when: string }) {
  if (!c.photos.length) return null;
  const prev = c.prevPhotos ?? [];
  if (!prev.length) return <div className="lv-photos">{c.photos.map((p) => <Pic key={p.id} id={p.id} alt={`${p.slot} photo`} />)}</div>;
  return (
    <div className="lv-photos ck-pairs">
      {c.photos.map((p) => {
        const before = p.slot !== "extra" ? prev.find((x) => x.slot === p.slot) : undefined;
        return (
          <figure key={p.id} className="ck-pair">
            <div className="ck-pair-imgs">
              <Pic id={p.id} alt={`${p.slot} photo`} />
              {before && <Pic id={before.id} alt={`${p.slot} photo, ${when}`} />}
            </div>
            <figcaption className="t-xs dim">{slotWord(p.slot)}{before ? `: this week, then ${when}` : ""}</figcaption>
          </figure>
        );
      })}
    </div>
  );
}

function Body({ c, review, strip, snippets }: { c: CheckinRow; review?: CheckinReview | null; strip?: WeekNumbers | null; snippets?: Snippet[] }) {
  const questions = c.template.sections.flatMap((s) => s.questions);
  const prevQs = c.prevTemplate?.sections.flatMap((s) => s.questions) ?? questions;
  const hasPrev = !!(c.prevAnswers && c.prevDueOn);
  const rows = answerRows({ questions, answers: c.answers }, hasPrev ? { questions: prevQs, answers: c.prevAnswers } : null);
  const when = hasPrev ? previousLabel(c.dueOn, c.prevDueOn!) ?? fmtDate(c.prevDueOn) : "";
  const waiting = c.reply == null && !c.reviewedAt;
  return (
    <>
      {strip && waiting && <WeekStrip w={strip} clientId={c.clientId} />}
      {hasPrev && <div className="ck-cols t-xs dim" aria-hidden><span /><span>This week</span><span>{when === "last week" ? "Last week" : when}</span></div>}
      <dl className={`lv-qa${hasPrev ? " ck-qa" : ""}`}>
        {rows.map((r) => (
          <div key={r.id} style={{ display: "contents" }}>
            <dt>{r.label}</dt>
            <dd>
              {withUnit(r, r.now)}
              {hasPrev && <Change r={r} when={when} />}
            </dd>
            {hasPrev && <dd className="ck-then"><span className="ck-then-l">{when === "last week" ? "Last week" : when}: </span>{withUnit(r, r.then)}</dd>}
          </div>
        ))}
      </dl>
      <Photos c={c} when={when} />
      {review && waiting && <ReviewPanel r={review.review} name={c.clientName} offPlan={review.offPlan} />}
      <div style={{ marginTop: 12 }}>
        <ReplyBox checkinId={c.id} clientId={c.clientId} name={c.clientName} initial={c.reply} snippets={snippets}
          attach={review && waiting ? { thisId: c.id, charts: review.review.charts.map((x) => ({ id: x.id, label: x.label, weight: x.weight })), photoSets: review.photoSets } : undefined} />
      </div>
      {c.reply != null && c.extras && <div className="ck-sent"><div className="t-xs dim">Sent with the reply</div><ReplyExtras x={c.extras} /></div>}
    </>
  );
}

const Chevron = () => <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden><path d="M6 3.5 10.5 8 6 12.5" strokeLinecap="round" strokeLinejoin="round" /></svg>;

/**
 * One check-in as Rhys reads it: the week's numbers from their logs, each answer against the
 * questions they were asked beside last week's, this week's photos beside last week's, and the
 * reply. Folded to one line when it's not the one to deal with now; it opens on click.
 */
export function CheckinView({ c, showName = false, folded = false, review, strip, snippets }: { c: CheckinRow; showName?: boolean; folded?: boolean; review?: CheckinReview | null; strip?: WeekNumbers | null; snippets?: Snippet[] }) {
  const title = `${showName ? `${c.clientFullName}, ` : ""}Due ${fmtDate(c.dueOn, "day")}`;
  const meta = `Sent ${fmtDate(c.submittedAt, "day")}${c.reviewedAt ? `, ${c.reply == null ? "reviewed" : "replied"} ${fmtDate(c.reviewedAt, "day")}` : ""}`;
  if (showName && c.reply == null && !c.reviewedAt) {
    return <details className="ck lv-card review-fold queue-entry" id={`ck-${c.id}`} open={!folded}>
      <summary className="ck-h"><span>{c.clientFullName}<small>{meta}, Due {fmtDate(c.dueOn)}</small></span></summary>
      <Body c={c} review={review} strip={strip} snippets={snippets} />
    </details>;
  }
  if (folded) {
    return (
      <details id={`ck-${c.id}`} className="ck ck-fold">
        <summary><Chevron /><span><b>{title}</b>{c.reply == null && !c.reviewedAt && <span className="chip accent" style={{ marginLeft: 8 }}>Waiting</span>}{c.extras?.loom && <span className="chip" style={{ marginLeft: 8 }}>Video</span>}</span><span className="s">{meta}</span></summary>
        <div className="ck-body"><Body c={c} snippets={snippets} /></div>
      </details>
    );
  }
  return (
    <div id={`ck-${c.id}`} className="ck lv-card">
      <div className="ck-h"><b>{title}{c.extras?.loom && <span className="chip" style={{ marginLeft: 8 }}>Video</span>}</b><span className="t-xs dim">{meta}</span></div>
      <Body c={c} review={review} strip={strip} snippets={snippets} />
    </div>
  );
}
