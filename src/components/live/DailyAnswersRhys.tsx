import type { Chart } from "@/domain/coaching/checkin-insights";
import { fmtDate } from "@/lib/dates";
import type { Who } from "@/server/db";
import { clientDaily } from "@/server/live/daily";
import { MiniChart } from "./MiniChart";
import "./daily-rhys.css";

/**
 * A client's answers to their tier's daily questions over the last 14 days, on Rhys's side only:
 * a small chart for each 1-to-10 and number question, every answer by day in one table (the word
 * for pick-one questions), then written answers with their dates. Shown only when there are answers.
 */
export async function DailyAnswersSection({ coach, clientId, name }: { coach: Who; clientId: string; name: string }) {
  const { today, series } = await clientDaily(coach, clientId, 14);
  if (series.length === 0) return null;
  const first = name.split(/\s+/)[0] ?? name;
  const numeric = series.filter((s) => s.kind === "scale" || s.kind === "number");
  const charts: Chart[] = numeric
    .map((s) => ({ id: s.id, label: s.label, unit: s.unit, scale: s.kind === "scale", weight: false, points: s.days.filter((d) => typeof d.v === "number").map((d) => ({ d: d.d, v: d.v as number })) }))
    .filter((c) => c.points.length >= 2);
  const grid = series.filter((s) => s.kind !== "text");
  const written = series.filter((s) => s.kind === "text");
  // the table reads newest first, like the written answers, so today is in view on a phone
  const days = series[0]!.days.map((d) => d.d).reverse();
  const answeredDays = new Set(series.flatMap((s) => s.days.filter((d) => d.v != null).map((d) => d.d))).size;

  return (
    <section className="lv-sec" aria-label="Daily answers">
      <h2 className="d-s">Daily answers</h2>
      <p className="t-xs dim" style={{ margin: "0 0 10px" }}>
        The last 14 days to {fmtDate(today, "day")}. {first} answered on {answeredDays} {answeredDays === 1 ? "day" : "days"}. Everything&apos;s optional, so a gap is just a day they skipped.
      </p>
      {charts.length > 0 && <div className="mc-grid dr-charts">{charts.map((c) => <MiniChart key={c.id} c={c} />)}</div>}
      {grid.length > 0 && (
        <div className="dr-scroll" role="region" aria-label="Answers by day" tabIndex={0}>
        <p className="swipe-hint">Slide the table sideways to see the rest →</p>
          <table className="dr-grid">
            <thead>
              <tr>
                <th scope="col" className="dr-q">Question</th>
                {days.map((d) => <th key={d} scope="col" className="num"><span className="dr-wd">{fmtDate(d, "day").slice(0, 3)}</span>{Number(d.slice(8))}</th>)}
              </tr>
            </thead>
            <tbody>
              {grid.map((s) => (
                <tr key={s.id}>
                  <th scope="row" className="dr-q">{s.label}{s.unit ? <span className="dim"> ({s.unit})</span> : s.kind === "scale" ? <span className="dim"> (1 to 10)</span> : null}</th>
                  {[...s.days].reverse().map((d) => <td key={d.d} className={s.kind === "choice" ? "dr-word" : "num"}>{cell(d.v)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {written.map((s) => {
        const said = [...s.days].reverse().filter((d) => typeof d.v === "string" && d.v);
        return (
          <div key={s.id} className="dr-text">
            <h3 className="dr-text-q">{s.label}</h3>
            <ul>
              {said.map((d) => <li key={d.d}><span className="dr-d num">{fmtDate(d.d, "day")}</span><span className="dr-a">{d.v}</span></li>)}
            </ul>
          </div>
        );
      })}
    </section>
  );
}

function cell(v: string | number | null) {
  if (v == null) return <><span className="dim" aria-hidden>–</span><span className="sr-only">no answer</span></>;
  if (typeof v === "number") return Number.isInteger(v) ? v.toLocaleString("en-GB") : v.toLocaleString("en-GB", { maximumFractionDigits: 1 });
  return v;
}
