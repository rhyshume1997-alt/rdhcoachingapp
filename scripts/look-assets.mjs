// Turns the source images for the app's look into the small files in public/look/.
// Usage: node scripts/look-assets.mjs <folder with the source JPEGs> [out folder, default public/look]
//
// - draw-*.jpeg (dark ink on off-white) -> <name>.webp: a trimmed ~480px alpha mask. Only the alpha
//   is used (CSS mask-image over var(--ink)), so the drawings flip with the theme.
// - badge-frame.jpeg (the empty round stamp with a beaded edge) -> badge-frame.webp, the same way:
//   the ring every badge is drawn in (components/brand/BadgeStamp.tsx).
// - texture-{light,dark}.jpeg -> grain-{light,dark}.webp: a 512px seamless tile of the grain alone
//   (the big shapes are taken out and only the fine weave is kept, as faint dark and light specks
//   with alpha), laid over --bg at full strength so the page colour itself never changes.
// - signin-{light,dark}.jpeg -> signin-{light,dark}-{1600,900}.webp for the sign-in pages.
// Re-runnable: it overwrites what's there and prints every file's size.
import sharp from "sharp";
import fs from "node:fs";
import path from "node:path";

const src = process.argv[2];
const out = process.argv[3] ?? "public/look";
if (!src || !fs.existsSync(src)) {
  console.error("usage: node scripts/look-assets.mjs <source folder> [out folder]");
  process.exit(1);
}
fs.mkdirSync(out, { recursive: true });
const find = (base) => {
  for (const ext of [".jpeg", ".jpg", ".png", ".webp"]) {
    const p = path.join(src, base + ext);
    if (fs.existsSync(p)) return p;
  }
  return null;
};
const sizes = [];
const note = (f) => sizes.push([path.basename(f), fs.statSync(f).size]);

// ---------- drawings ----------
const DRAWINGS = ["barbell", "trainers", "notebook", "envelope", "calendar", "plate", "kettlebell", "clipboard", "books", "plate-iron", "hourglass", "sticky", "badge-frame", "rack", "stopwatch", "tape", "bowl", "folder", "plug", "chain", "bench", "mug", "kettlebells", "chalk", "box"];
for (const name of DRAWINGS) {
  const base = name === "badge-frame" ? name : `draw-${name}`;
  const file = find(base);
  if (!file) { console.warn(`skip ${base}: not found`); continue; }
  const { data, info } = await sharp(file).greyscale().raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info;
  // paper level: the median of the border, so a slightly warm or uneven sheet still goes clear
  const edge = [];
  for (let x = 0; x < w; x += 7) { edge.push(data[x], data[(h - 1) * w + x]); }
  for (let y = 0; y < h; y += 7) { edge.push(data[y * w], data[y * w + w - 1]); }
  edge.sort((a, b) => a - b);
  const paper = edge[edge.length >> 1];
  const ink = 30;
  const alpha = Buffer.alloc(w * h);
  for (let i = 0; i < w * h; i++) {
    // anything within a few levels of the paper is fully clear; the ink ramps to solid
    let a = (paper - 10 - data[i]) / (paper - 10 - ink);
    a = Math.max(0, Math.min(1, a));
    alpha[i] = Math.round(Math.pow(a, 0.8) * 255);
  }
  // black RGB + that alpha, trimmed to the drawing with a small margin, longest side 480
  const rgba = Buffer.alloc(w * h * 4);
  for (let i = 0; i < w * h; i++) rgba[i * 4 + 3] = alpha[i];
  let minX = w, minY = h, maxX = 0, maxY = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (alpha[y * w + x] > 24) { if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; }
  const pad = 24;
  const left = Math.max(0, minX - pad), top = Math.max(0, minY - pad);
  const cw = Math.min(w, maxX + pad) - left, ch = Math.min(h, maxY + pad) - top;
  const dest = path.join(out, `${name}.webp`);
  await sharp(rgba, { raw: { width: w, height: h, channels: 4 } })
    .extract({ left, top, width: cw, height: ch })
    .resize({ width: 480, height: 480, fit: "inside" })
    .webp({ quality: 80, alphaQuality: 70, effort: 6 })
    .toFile(dest);
  note(dest);
}

// ---------- grain tiles ----------
const T = 512;
for (const theme of ["light", "dark"]) {
  const file = find(`texture-${theme}`);
  if (!file) { console.warn(`skip texture-${theme}: not found`); continue; }
  // a 1024px piece from the middle at half size keeps the weave fine
  const meta = await sharp(file).metadata();
  const crop = Math.min(1024, meta.width, meta.height);
  const piece = sharp(file).extract({ left: (meta.width - crop) >> 1, top: (meta.height - crop) >> 1, width: crop, height: crop }).resize(T, T).greyscale();
  const base = await piece.clone().raw().toBuffer();
  const blur = await piece.clone().blur(6).raw().toBuffer();
  // high pass: the grain on its own, with no shading or blotches that would show as a repeat
  const hp = new Float32Array(T * T);
  for (let i = 0; i < T * T; i++) hp[i] = base[i] - blur[i];
  // seamless: cross-fade with the same tile shifted by half, weighted so the edges are the shifted
  // copy (which wraps cleanly) and the middle is the original
  const f = (v) => Math.sin((Math.PI * (v + 0.5)) / T);
  const seam = new Float32Array(T * T);
  for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
    const wgt = Math.min(f(x), f(y)) ** 2;
    const sx = (x + T / 2) % T, sy = (y + T / 2) % T;
    // grain adds as noise, so blend by energy to keep the strength even across the tile
    seam[y * T + x] = hp[y * T + x] * Math.sqrt(wgt) + hp[sy * T + sx] * Math.sqrt(1 - wgt);
  }
  let sd = 0;
  for (let i = 0; i < T * T; i++) sd += seam[i] * seam[i];
  sd = Math.sqrt(sd / (T * T)) || 1;
  // one colour per theme keeps the file small: dark specks on the light paper, light specks on the
  // charcoal. The strength caps at about 8%, in a few steps (fewer levels compress far better)
  const MAX = theme === "dark" ? 0.07 : 0.08;
  const STEPS = 5;
  const v = theme === "dark" ? 255 : 0;
  const rgba = Buffer.alloc(T * T * 4);
  for (let i = 0; i < T * T; i++) {
    const z = (theme === "dark" ? seam[i] : -seam[i]) / sd;
    const a = Math.max(0, Math.min(2.5, z)) / 2.5;
    rgba[i * 4] = rgba[i * 4 + 1] = rgba[i * 4 + 2] = v;
    rgba[i * 4 + 3] = Math.round((Math.round(a * STEPS) / STEPS) * MAX * 255);
  }
  const dest = path.join(out, `grain-${theme}.webp`);
  await sharp(rgba, { raw: { width: T, height: T, channels: 4 } }).webp({ lossless: true, effort: 6 }).toFile(dest);
  note(dest);
}

// ---------- sign-in photos ----------
for (const theme of ["light", "dark"]) {
  const file = find(`signin-${theme}`);
  if (!file) { console.warn(`skip signin-${theme}: not found`); continue; }
  for (const wdt of [1600, 900]) {
    const dest = path.join(out, `signin-${theme}-${wdt}.webp`);
    await sharp(file).resize({ width: wdt }).webp({ quality: wdt > 1000 ? 62 : 66, effort: 6 }).toFile(dest);
    note(dest);
  }
}

let total = 0;
for (const [n, b] of sizes) { total += b; console.log(`${n.padEnd(26)} ${(b / 1024).toFixed(1).padStart(6)} KB`); }
console.log(`${"total".padEnd(26)} ${(total / 1024).toFixed(1).padStart(6)} KB`);
