export function CoachHeader({ title, summary }: { title: string; summary: string }) {
  return (
    <header className="coach-section-head">
      <h1 className="d-xl">{title}</h1>
      <p>{summary}</p>
    </header>
  );
}
