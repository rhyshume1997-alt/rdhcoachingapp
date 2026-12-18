/** A lightweight continuation of the launch mark's wave, drawn once on the server. */
export function CoachWave() {
  return (
    <svg className="coach-wave" viewBox="0 0 440 220" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="strand" x1="0" x2="1" y1="0" y2=".25">
          <stop offset=".20" stopColor="#fff" stopOpacity="0" />
          <stop offset=".42" stopColor="#fff" stopOpacity=".28" />
          <stop offset=".68" stopColor="#fff" stopOpacity=".9" />
          <stop offset="1" stopColor="#fff" stopOpacity=".2" />
        </linearGradient>
      </defs>
      <g fill="none" stroke="url(#strand)" strokeWidth="1.15">
        {Array.from({ length: 26 }, (_, i) => (
          <path key={i} d={`M-5 ${155+i*2} C165 ${220-i*5} 198 ${-45+i*9} 306 ${45+i*3} S450 ${83-i*6} 492 ${-5-i*2}`} />
        ))}
      </g>
    </svg>
  );
}

export function CoachHeader({ title, summary }: { title: string; summary: string }) {
  return (
    <header className="coach-brief coach-section-head">
      <CoachWave />
      <h1 className="d-xl">{title}</h1>
      <p>{summary}</p>
    </header>
  );
}

export function ClientInitials({ name }: { name: string }) {
  const parts = name.trim().split(/\s+/);
  const initials = parts.length > 1 ? [parts[0], parts.at(-1)] : parts;
  return <span className="coach-initials" aria-hidden="true">{initials.map(p => Array.from(p ?? "")[0]).join("").toUpperCase()}</span>;
}
