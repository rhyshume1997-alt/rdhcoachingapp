import { paintGrain } from "@/components/brand/grain-canvas";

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

/**
 * A 1080x1920 story image of one PR: the lift, the weight and reps, and the RDH wordmark. It takes
 * the same ShareCardData as the receipt and only reads the title, date, first name and the first PR,
 * so bodyweight, photos and nutrition still can't get in. Light or dark to match the app, on the
 * app's paper grain.
 * Brand fonts only: Bebas Neue for the numbers, Supreme for the words.
 */
export async function renderPrCard(d: ShareCardData, theme: "light" | "dark" = "light"): Promise<Blob> {
  const pr = d.prs?.[0];
  if (!pr) throw new Error("No PR to share");
  await Promise.all([document.fonts.load("200px 'Bebas Neue'"), document.fonts.load("700 40px Supreme"), document.fonts.load("600 40px Supreme")]).catch(() => undefined);
  await document.fonts.ready;
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const x = c.getContext("2d")!;
  const t = theme === "dark"
    ? { bg: "#16140F", ink: "#F3EEE4", muted: "#A79E8E", accent: "#8FB1E6", line: "rgba(243,238,228,.22)", chip: "#8FB1E6", chipInk: "#0E1B30" }
    : { bg: "#F5F1EA", ink: "#22201C", muted: "#5A5246", accent: "#365C9E", line: "rgba(34,32,28,.22)", chip: "#8FB1E6", chipInk: "#0E1B30" };
  x.fillStyle = t.bg; x.fillRect(0, 0, W, H);
  // the app's paper grain behind everything, faint enough that the words keep their contrast
  await paintGrain(x, W, H, theme);
  const L = 100, R = W - 100;
  const font = (px: number, kind: "d" | "t", weight = 700) => (kind === "d" ? `${px}px 'Bebas Neue'` : `${weight} ${px}px Supreme, sans-serif`);
  const put = (s: string, px: number, kind: "d" | "t", color: string, y: number, weight = 700, align: CanvasTextAlign = "left", at = L) => {
    x.font = font(px, kind, weight); x.fillStyle = color; x.textAlign = align; x.fillText(s, at, y);
  };
  // shrink a line until it fits the width
  const fit = (s: string, px: number, kind: "d" | "t", weight = 700) => {
    let size = px;
    x.font = font(size, kind, weight);
    while (size > 40 && x.measureText(s).width > R - L) { size -= 6; x.font = font(size, kind, weight); }
    return size;
  };

  await drawWordmark(x, L, 150, 300, t.ink);
  x.fillStyle = t.chip; x.fillRect(L, 560, 260, 96);
  put("NEW PR", 76, "d", t.chipInk, 634, 400, "left", L + 26);
  const name = d.title.toUpperCase();
  put(name, fit(name, 120, "d"), "d", t.ink, 820, 400);
  const lift = pr.detail.toUpperCase();
  put(lift, fit(lift, 330, "d"), "d", t.accent, 1160, 400);
  if (pr.exercise && pr.exercise !== d.title) put(pr.exercise, 44, "t", t.muted, 1250, 600);
  x.strokeStyle = t.line; x.lineWidth = 3; x.beginPath(); x.moveTo(L, 1340); x.lineTo(R, 1340); x.stroke();
  put(d.date.toUpperCase(), 40, "t", t.muted, 1420, 700);
  if (d.firstName) put(`LIFTED BY ${d.firstName.toUpperCase()}`, 40, "t", t.muted, 1480, 700);
  put("COACHED BY RHYS · RDH COACHING", 34, "t", t.muted, 1780, 700);
  return await new Promise((res) => c.toBlob((b) => res(b!), "image/png"));
}

/** The RDH wordmark in one ink colour (the source still carries an old gradient). */
export async function drawWordmark(x: CanvasRenderingContext2D, left: number, top: number, width: number, color: string) {
  const img = new Image();
  img.src = "/brand/rdh-wordmark.webp";
  try { await img.decode(); } catch { x.font = "120px 'Bebas Neue'"; x.fillStyle = color; x.textAlign = "left"; x.fillText("RDH", left, top + 100); return; }
  const h = Math.round((width * img.naturalHeight) / img.naturalWidth);
  const o = document.createElement("canvas");
  o.width = width; o.height = h;
  const ox = o.getContext("2d")!;
  ox.drawImage(img, 0, 0, width, h);
  ox.globalCompositeOperation = "source-in";
  ox.fillStyle = color; ox.fillRect(0, 0, width, h);
  x.drawImage(o, left, top);
}

/** Share an image through the phone's share sheet, or download it where that isn't there. */
export async function shareImage(blob: Blob, filename: string, title: string): Promise<"shared" | "downloaded" | "cancelled"> {
  const file = new File([blob], filename, { type: "image/png" });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title }); return "shared"; } catch { return "cancelled"; }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return "downloaded";
}
