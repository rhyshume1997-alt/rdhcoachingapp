/* The RDH wordmark. The source asset still carries the retired blue/purple gradient, so it is
   rendered white exactly as the website does (brightness(0) invert(1)) until a mono asset exists. */
export function Wordmark({ height = 22, tone = "white" }: { height?: number; tone?: "white" | "black" }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src="/brand/rdh-wordmark.webp"
      alt="RDH Coaching"
      width={Math.round((height * 480) / 228)}
      height={height}
      style={{ height, width: "auto", filter: tone === "white" ? "brightness(0) invert(1)" : "brightness(0)" }}
    />
  );
}
