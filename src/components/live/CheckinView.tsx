import type { CheckinRow } from "@/server/live/coach";
import { ReplyBox } from "./RhysForms";

const fmt = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });

/** One check-in as Rhys reads it: answers against the questions they were asked, photos, reply. */
export function CheckinView({ c, showName = false }: { c: CheckinRow; showName?: boolean }) {
  const questions = c.template.sections.flatMap((s) => s.questions);
  const val = (v: unknown) => (v == null || v === "" ? "–" : typeof v === "object" ? JSON.stringify(v) : String(v));
  return (
    <div className="lv-card">
      <div className="lv-acts" style={{ justifyContent: "space-between" }}>
        <b>{showName ? `${c.clientName} · ` : ""}Week of {fmt(`${c.dueOn}T12:00:00Z`)}</b>
        <span className="t-xs dim">Sent {fmt(c.submittedAt)}{c.reviewedAt ? ` · replied ${fmt(`${c.reviewedAt}T12:00:00Z`)}` : ""}</span>
      </div>
      <dl className="lv-qa">
        {questions.map((q) => (
          <div key={q.id} style={{ display: "contents" }}><dt>{q.label}</dt><dd>{val(c.answers[q.id])}{q.kind === "number" && q.unit && c.answers[q.id] != null ? ` ${q.unit}` : ""}</dd></div>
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
      <div style={{ marginTop: 12 }}><ReplyBox checkinId={c.id} clientId={c.clientId} initial={c.reply} /></div>
    </div>
  );
}
