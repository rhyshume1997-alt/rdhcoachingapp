import type { StoryCard } from "@/domain/engagement/proof";
import { paintGrain } from "@/components/brand/grain-canvas";

/**
 * A 1080×1920 story image of a client's win or words, drawn on a canvas in the browser. Like the
 * share card, it has its own fixed palette (the app's light or dark tokens as hex), so the picture
 * looks the same whatever Rhys's screen is set to. It only ever gets a StoryCard, which has no
 * fields for bodyweight, photos or food.
 */

const W = 1080, H = 1920;
const PALETTE = {
  light: { bg: "#F6F1E9", raise: "#FFFCF7", ink: "#25221E", muted: "#5D574E", line: "rgba(37,34,30,.16)", accent: "#6A93D5", accentInk: "#3A62A6", onAccent: "#0E1B30" },
  dark: { bg: "#1A1816", raise: "#252220", ink: "#F2ECE3", muted: "#C6BEB2", line: "rgba(242,236,227,.18)", accent: "#8FB1E6", accentInk: "#A6C3EF", onAccent: "#0E1B30" },
} as const;
export type StoryTheme = keyof typeof PALETTE;

let logo: Promise<HTMLImageElement | null> | null = null;
const loadLogo = () => (logo ??= new Promise((res) => {
  const img = new Image();
  img.onload = () => res(img);
  img.onerror = () => res(null);
  img.src = "/brand/rdh-wordmark.webp";
}));

/** The wordmark in one colour (the source still carries the retired gradient). */
async function tintedLogo(color: string, height: number): Promise<HTMLCanvasElement | null> {
  const img = await loadLogo();
  if (!img) return null;
  const w = Math.round((img.naturalWidth / img.naturalHeight) * height);
  const c = document.createElement("canvas");
  c.width = w; c.height = height;
  const x = c.getContext("2d")!;
  x.drawImage(img, 0, 0, w, height);
  x.globalCompositeOperation = "source-in";
  x.fillStyle = color;
  x.fillRect(0, 0, w, height);
  return c;
}

function wrap(x: CanvasRenderingContext2D, text: string, max: number): string[] {
  const out: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (x.measureText(next).width <= max || !line) line = next;
    else { out.push(line); line = word; }
  }
  if (line) out.push(line);
  return out;
}

const DISPLAY = "'Bebas Neue', 'Arial Narrow', sans-serif";
const TEXT = "Supreme, system-ui, sans-serif";

export async function renderProofStory(d: StoryCard, theme: StoryTheme): Promise<Blob> {
  const p = PALETTE[theme];
  await Promise.all([document.fonts.load(`200px ${DISPLAY}`), document.fonts.load(`700 40px ${TEXT}`)]).catch(() => {});
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const x = c.getContext("2d")!;
  const spaced = (px: number) => { (x as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = `${px}px`; };

  x.fillStyle = p.bg; x.fillRect(0, 0, W, H);
  // the app's paper grain behind the words (it tops out at 8%, so contrast holds)
  await paintGrain(x, W, H, theme);
  const L = 110, R = W - 110;

  // top: who it's from, on a hairline
  spaced(6);
  x.fillStyle = p.accentInk; x.font = `800 30px ${TEXT}`; x.textAlign = "left";
  x.fillText("RDH COACHING", L, 190);
  x.fillStyle = p.muted; x.textAlign = "right";
  x.fillText(d.kind === "testimonial" ? "CLIENT WORDS" : "CLIENT WIN", R, 190);
  spaced(0);
  x.fillStyle = p.line; x.fillRect(L, 226, R - L, 3);

  // the middle is drawn on its own canvas first, so it can sit centred between header and footer
  const m = document.createElement("canvas");
  m.width = W; m.height = H;
  const y1 = drawMiddle(m.getContext("2d")!, d, p, L, R);
  const top = 240, bottom = 1610;
  x.drawImage(m, 0, Math.max(top, Math.round(top + (bottom - top - y1) / 2 - 40)));

  // bottom: the person (first name with their yes, otherwise "A client") and the wordmark
  x.fillStyle = p.line; x.fillRect(L, 1620, R - L, 3);
  spaced(5);
  x.fillStyle = p.ink; x.font = `800 34px ${TEXT}`; x.textAlign = "left";
  x.fillText(d.who.toUpperCase(), L, 1700);
  spaced(0);
  const mark = await tintedLogo(p.ink, 84);
  if (mark) x.drawImage(mark, R - mark.width, 1640);
  else { x.fillStyle = p.ink; x.textAlign = "right"; x.font = `96px ${DISPLAY}`; x.fillText("RDH", R, 1715); }
  x.fillStyle = p.muted; x.textAlign = "left"; x.font = `600 28px ${TEXT}`;
  x.fillText(d.kind === "testimonial" ? "In their own words. Shared with their say-so." : "Logged in the RDH app. Shared with their say-so.", L, 1790);

  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("no image"))), "image/png"));
}

/** The eyebrow, then the win or the words. Starts at y = 0 and returns how tall it came out. */
function drawMiddle(x: CanvasRenderingContext2D, d: StoryCard, p: (typeof PALETTE)[StoryTheme], L: number, R: number): number {
  let y = 130;
  // the eyebrow, with a left accent rule
  x.fillStyle = p.accent; x.fillRect(L, y - 112, 12, 132);
  x.fillStyle = p.ink; x.textAlign = "left"; x.font = `150px ${DISPLAY}`;
  x.fillText(d.eyebrow.toUpperCase(), L + 44, y);
  y += 60;

  if (d.kind === "testimonial") {
    x.fillStyle = p.accentInk; x.font = `240px ${DISPLAY}`;
    x.fillText("\u201C", L - 6, y + 190);
    y += 250;
    x.fillStyle = p.ink; x.font = `600 54px ${TEXT}`;
    for (const l of wrap(x, d.big, R - L).slice(0, 12)) { x.fillText(l, L, y); y += 78; }
    return y;
  }
  y += 50;
  x.fillStyle = p.ink; x.font = `700 54px ${TEXT}`;
  for (const l of wrap(x, d.title, R - L).slice(0, 2)) { x.fillText(l, L, y); y += 66; }
  y += 30;
  if (d.from) {
    x.fillStyle = p.muted; x.font = `150px ${DISPLAY}`;
    x.fillText(d.from.toUpperCase(), L, y + 125);
    y += 170;
    x.fillStyle = p.accentInk; x.font = `700 64px ${TEXT}`;
    x.fillText("\u2193", L + 6, y + 40);
    y += 70;
  }
  // the set itself, big, in the "earned" blue
  let size = 260;
  x.font = `${size}px ${DISPLAY}`;
  while (x.measureText(d.big.toUpperCase()).width > R - L && size > 120) { size -= 10; x.font = `${size}px ${DISPLAY}`; }
  x.fillStyle = p.accentInk;
  x.fillText(d.big.toUpperCase(), L, y + size * 0.82);
  y += size + 20;
  x.fillStyle = p.line; x.fillRect(L, y, R - L, 3);
  y += 80;
  x.fillStyle = p.muted; x.font = `600 44px ${TEXT}`;
  for (const l of wrap(x, d.detail, R - L).slice(0, 3)) { x.fillText(l, L, y); y += 62; }
  return y;
}
