/* The RDH wordmark. The source asset still carries the retired gradient, so it is rendered as a
   single ink colour that follows the theme (--logo-filter) until a mono SVG exists. */
export function Wordmark({ height = 22, tone = "theme" }: { height?: number; tone?: "theme" | "white" | "black" }) {
  const filter = tone === "theme" ? "var(--logo-filter)" : tone === "white" ? "brightness(0) invert(1)" : "brightness(0)";
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src="/brand/rdh-wordmark.webp"
      alt="RDH Coaching"
      width={Math.round((height * 480) / 228)}
      height={height}
      style={{ height, width: "auto", filter }}
    />
  );
}
