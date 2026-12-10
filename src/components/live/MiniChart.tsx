import type { Chart } from "@/domain/coaching/checkin-insights";
import { fmtDate } from "@/lib/dates";
import "./review.css";

const W = 200, H = 56, PAD_X = 6, PAD_Y = 8;

export const chartValue = (v: number, unit: string) =>
  `${Number.isInteger(v) ? v.toLocaleString("en-GB") : v.toFixed(1)}${unit === "%" || unit === "h" ? unit : unit ? ` ${unit}` : ""}`;

/**
 * One measure over time, as a small multiple: a 2px line, an 8px marker on the latest point and its
 * value in the caption. Scale answers always sit on 1–10 so two scale charts read the same way.
 * Each point has a hover title, and a hidden table carries the numbers for screen readers.
 */
export function MiniChart({ c }: { c: Chart }) {
  const pts = c.points;
  const vs = pts.map((p) => p.v);
  let lo = c.scale ? 1 : Math.min(...vs), hi = c.scale ? 10 : Math.max(...vs);
  if (c.unit === "%") { lo = Math.min(lo, 0); hi = Math.max(hi, 100); }
  if (hi === lo) { lo -= 1; hi += 1; }
  const x = (i: number) => PAD_X + (pts.length === 1 ? (W - 2 * PAD_X) / 2 : (i * (W - 2 * PAD_X)) / (pts.length - 1));
  const y = (v: number) => PAD_Y + (1 - (v - lo) / (hi - lo)) * (H - 2 * PAD_Y);
  const last = pts[pts.length - 1]!;
  const line = pts.map((p, i) => `${x(i).toFixed(1)},${y(p.v).toFixed(1)}`).join(" ");
  const label = `${c.label}: ${pts.length} points from ${fmtDate(pts[0]!.d)} to ${fmtDate(last.d)}, latest ${chartValue(last.v, c.unit)}`;
  return (
    <figure className="mc">
      <figcaption><span className="mc-l">{c.label}</span><span className="mc-v num">{chartValue(last.v, c.unit)}</span></figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>
        <line x1={0} x2={W} y1={H - 0.5} y2={H - 0.5} className="mc-base" />
        {pts.length > 1 && <polyline points={line} className="mc-line" />}
        {pts.map((p, i) => (
          <circle key={p.d} cx={x(i)} cy={y(p.v)} r={10} className="mc-hit"><title>{`${fmtDate(p.d)}: ${chartValue(p.v, c.unit)}`}</title></circle>
        ))}
        <circle cx={x(pts.length - 1)} cy={y(last.v)} r={4} className="mc-dot" />
      </svg>
      <div className="mc-x num"><span>{fmtDate(pts[0]!.d)}</span><span>{fmtDate(last.d)}</span></div>
      <table className="sr-only">
        <caption>{c.label}</caption>
        <tbody>{pts.map((p) => <tr key={p.d}><th scope="row">{fmtDate(p.d)}</th><td>{chartValue(p.v, c.unit)}</td></tr>)}</tbody>
      </table>
    </figure>
  );
}
