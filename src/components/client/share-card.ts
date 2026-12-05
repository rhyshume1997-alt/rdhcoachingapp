/**
 * Renders a 1080x1920 Instagram story image of a session as a paper "training receipt".
 * Pure canvas, no dependencies, uses the already loaded brand fonts.
 * Privacy: only receives the fields the client toggled on. Bodyweight, photos and nutrition
 * are not part of this type at all, so they cannot leak into a shared image by accident.
 */
export interface ShareCardData {
  title: string; // "UPPER 3"
  date: string; // "SAT 5 DEC 2026"
  durationMin?: number;
  workingSets?: number;
  volumeKg?: number;
  comparison?: string; // "1.4× the weight of a London bus"
  prs?: { exercise: string; detail: string }[];
  lines?: { name: string; best: string }[];
  firstName?: string;
}

const W = 1080, H = 1920;

export async function renderShareCard(d: ShareCardData): Promise<Blob> {
  await document.fonts.ready;
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const x = c.getContext("2d")!;
  const paper = "#FFFDF9", ink = "#22201C", muted = "#5A5246", accent = "#365C9E", backdrop = "#C9D8EF";
  x.fillStyle = backdrop; x.fillRect(0, 0, W, H);
  // receipt body with torn bottom edge
  const L = 110, R = W - 110, T = 250, B = 1640;
  x.fillStyle = paper;
  x.beginPath(); x.moveTo(L, T); x.lineTo(R, T); x.lineTo(R, B);
  for (let i = R; i > L; i -= 30) { x.lineTo(i - 15, B + 18); x.lineTo(i - 30, B); }
  x.closePath(); x.fill();

  let y = T + 110;
  const text = (s: string, px: number, font: "d" | "t", color = ink, weight = 700, align: CanvasTextAlign = "left", at = L + 70) => {
    x.fillStyle = color; x.textAlign = align;
    x.font = font === "d" ? `${px}px 'Bebas Neue'` : `${weight} ${px}px Supreme, sans-serif`;
    x.fillText(s, at, y);
  };
  const dash = () => { x.strokeStyle = "rgba(22,19,14,.35)"; x.setLineDash([10, 10]); x.lineWidth = 3; x.beginPath(); x.moveTo(L + 70, y); x.lineTo(R - 70, y); x.stroke(); x.setLineDash([]); };

  text("RDH COACHING · TRAINING RECEIPT", 30, "t", accent, 800); y += 120;
  text(d.title.toUpperCase(), 150, "d"); y += 64;
  text(d.date, 34, "t", muted, 600); y += 60; dash(); y += 90;

  const row = (k: string, v: string) => { text(k, 38, "t", muted, 600); text(v, 64, "d", ink, 400, "right", R - 70); y += 86; };
  if (d.durationMin != null) row("Duration", `${d.durationMin} MIN`);
  if (d.workingSets != null) row("Working sets", `${d.workingSets}`);
  if (d.volumeKg != null) row("Total volume", `${d.volumeKg.toLocaleString("en-GB")} KG`);
  if (d.comparison) { y -= 10; text(d.comparison, 32, "t", accent, 700); y += 40; text("All working reps added together.", 26, "t", muted, 500); y += 60; }
  dash(); y += 80;

  if (d.lines?.length) {
    for (const l of d.lines.slice(0, 6)) { text(l.name, 34, "t", ink, 600); text(l.best, 34, "t", ink, 700, "right", R - 70); y += 58; }
    y += 20; dash(); y += 80;
  }
  if (d.prs?.length) {
    x.fillStyle = "#8FB1E6"; x.fillRect(L + 70, y - 52, 150, 66);
    text("PR ×" + d.prs.length, 52, "d", "#0E1B30", 400, "left", L + 86); y += 70;
    for (const p of d.prs.slice(0, 3)) { text(p.exercise, 36, "t", ink, 700); y += 48; text(p.detail, 30, "t", muted, 600); y += 64; }
  }
  y = B - 60;
  text(d.firstName ? `LOGGED BY ${d.firstName.toUpperCase()}` : "", 26, "t", muted, 700);
  text("THANK YOU FOR TRAINING", 26, "t", muted, 700, "right", R - 70);

  x.fillStyle = paper; x.textAlign = "center"; x.font = "64px 'Bebas Neue'";
  x.fillText("RDH", W / 2, 1810);
  return await new Promise((res) => c.toBlob((b) => res(b!), "image/png"));
}
