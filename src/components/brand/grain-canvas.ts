/**
 * The app's paper grain on a story image's background (`public/look/grain-{light,dark}.webp`, made
 * by scripts/look-assets.mjs). Faint specks at no more than 8% (dark on the light paper, light on the
 * charcoal), painted over the flat background and under everything else, so the words keep their
 * contrast. If the tile can't load, the background just stays flat. Adds no data of any kind.
 */
export async function paintGrain(x: CanvasRenderingContext2D, width: number, height: number, theme: "light" | "dark"): Promise<void> {
  const img = new Image();
  img.src = `/look/grain-${theme}.webp`;
  try { await img.decode(); } catch { return; }
  const pattern = x.createPattern(img, "repeat");
  if (!pattern) return;
  // a story is ~1080 wide: twice the tile's size, like the page on a phone's screen
  pattern.setTransform(new DOMMatrix().scale(2));
  x.save();
  x.fillStyle = pattern;
  x.fillRect(0, 0, width, height);
  x.restore();
}
