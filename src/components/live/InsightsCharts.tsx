import type { ReactNode } from "react";

/**
 * Small charts for Numbers, drawn as inline SVG on the server. One measure per chart, in ink and
 * muted (blue is for actions, so none here), the latest value written next to the title, a hover
 * title on every mark, and a hidden table with the same numbers for screen readers.
 */

export interface Point { key: string; label: string; v: number | null; note?: string }

const W = 320, H = 92, PAD_T = 8, PAD_B = 4;

const show = (v: number | null, unit: string) =>
  v == null ? "none" : `${Number.isInteger(v) ? v.toLocaleString("en-GB") : v.toFixed(1)}${unit}`;

function Frame({ title, latest, label, children, table, axis }: { title: string; latest: string; label: string; children: ReactNode; table: ReactNode; axis: [string, string] }) {
  return (
    <figure className="ins-c">
      <figcaption><span className="ins-cl">{title}</span><span className="ins-cv num">{latest}</span></figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} preserveAspectRatio="none">{children}</svg>
      <div className="ins-cx num"><span>{axis[0]}</span><span>{axis[1]}</span></div>
      {table}
    </figure>
  );
}

function Table({ title, points, unit }: { title: string; points: Point[]; unit: string }) {
  return (
    <table className="sr-only">
      <caption>{title}</caption>
      <tbody>{points.map((p) => <tr key={p.key}><th scope="row">{p.label}</th><td>{show(p.v, unit)}{p.note ? ` (${p.note})` : ""}</td></tr>)}</tbody>
    </table>
  );
}

/** Columns from a zero baseline, 4px rounded tops, a 2px gap between them. A part-done last column is lighter and says so. */
export function Columns({ title, points, unit = "", partialLast = false }: { title: string; points: Point[]; unit?: string; partialLast?: boolean }) {
  const max = Math.max(1, ...points.map((p) => p.v ?? 0));
  const n = points.length;
  const step = W / n, bw = Math.max(2, step - 2);
  const last = points[n - 1];
  const latest = last ? `${show(last.v, unit)}${partialLast ? " so far" : ""}` : "";
  const label = `${title}, ${points[0]?.label ?? ""} to ${last?.label ?? ""}. Latest ${latest}. Highest ${show(max, unit)}.`;
  return (
    <Frame title={title} latest={latest} label={label} axis={[points[0]?.label ?? "", last?.label ?? ""]} table={<Table title={title} points={points} unit={unit} />}>
      <line x1={0} x2={W} y1={H - PAD_B + 0.5} y2={H - PAD_B + 0.5} className="ins-base" />
      {points.map((p, i) => {
        const v = p.v ?? 0;
        const h = v > 0 ? Math.max(2, ((H - PAD_T - PAD_B) * v) / max) : 0;
        const x = i * step + 1, y = H - PAD_B - h;
        const r = Math.min(4, bw / 2, h);
        const part = partialLast && i === n - 1;
        return (
          <g key={p.key}>
            {h > 0 && <path d={`M${x},${H - PAD_B} V${y + r} Q${x},${y} ${x + r},${y} H${x + bw - r} Q${x + bw},${y} ${x + bw},${y + r} V${H - PAD_B} Z`} className={part ? "ins-col part" : i === n - 1 || (partialLast && i === n - 2) ? "ins-col now" : "ins-col"} />}
            <rect x={i * step} y={0} width={step} height={H} className="ins-hit"><title>{`${p.label}: ${show(p.v, unit)}${part ? " so far" : ""}${p.note ? ` (${p.note})` : ""}`}</title></rect>
          </g>
        );
      })}
    </Frame>
  );
}

/** A 2px line with an 8px marker on the latest value. Gaps where there's no value. */
export function Line({ title, points, unit = "", floor0 = true, max100 = false }: { title: string; points: Point[]; unit?: string; floor0?: boolean; max100?: boolean }) {
  const vs = points.map((p) => p.v).filter((v): v is number => v != null);
  let lo = floor0 ? 0 : Math.min(...vs), hi = max100 ? 100 : Math.max(1, ...vs);
  if (!vs.length) { lo = 0; hi = 1; }
  if (hi === lo) hi = lo + 1;
  const n = points.length;
  const x = (i: number) => (n === 1 ? W / 2 : 4 + (i * (W - 8)) / (n - 1));
  const y = (v: number) => PAD_T + (1 - (v - lo) / (hi - lo)) * (H - PAD_T - PAD_B - 4);
  const lastI = points.map((p) => p.v != null).lastIndexOf(true);
  const last = lastI >= 0 ? points[lastI]! : null;
  const runs: string[] = [];
  let cur: string[] = [];
  points.forEach((p, i) => {
    if (p.v == null) { if (cur.length) runs.push(cur.join(" ")); cur = []; return; }
    cur.push(`${x(i).toFixed(1)},${y(p.v).toFixed(1)}`);
  });
  if (cur.length) runs.push(cur.join(" "));
  const latest = last ? show(last.v, unit) : "none yet";
  const label = `${title}, ${points[0]?.label ?? ""} to ${points[n - 1]?.label ?? ""}. Latest ${latest}${last ? ` (${last.label})` : ""}.`;
  return (
    <Frame title={title} latest={latest} label={label} axis={[points[0]?.label ?? "", points[n - 1]?.label ?? ""]} table={<Table title={title} points={points} unit={unit} />}>
      <line x1={0} x2={W} y1={H - PAD_B + 0.5} y2={H - PAD_B + 0.5} className="ins-base" />
      {runs.map((r, i) => (r.includes(" ") ? <polyline key={i} points={r} className="ins-line" /> : null))}
      {points.map((p, i) => (p.v == null ? null : (
        <circle key={p.key} cx={x(i)} cy={y(p.v)} r={9} className="ins-hit"><title>{`${p.label}: ${show(p.v, unit)}${p.note ? ` (${p.note})` : ""}`}</title></circle>
      )))}
      {last && <circle cx={x(lastI)} cy={y(last.v!)} r={4} className="ins-dot" />}
    </Frame>
  );
}

/** Horizontal bars with the count written at the end of each (for a few buckets). */
export function Bars({ title, rows }: { title: string; rows: { label: string; n: number }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.n));
  const total = rows.reduce((t, r) => t + r.n, 0);
  return (
    <figure className="ins-c ins-bars">
      <figcaption><span className="ins-cl">{title}</span><span className="ins-cv num">{total.toLocaleString("en-GB")} {total === 1 ? "client" : "clients"}</span></figcaption>
      <ul>
        {rows.map((r) => (
          <li key={r.label}>
            <span className="ins-bl">{r.label}</span>
            <span className="ins-bt" aria-hidden><span className="ins-bf" style={{ width: `${(r.n / max) * 100}%` }} /></span>
            <span className="ins-bn num">{r.n}</span>
          </li>
        ))}
      </ul>
    </figure>
  );
}
