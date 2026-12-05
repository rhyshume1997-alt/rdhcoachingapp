import "server-only";

/** Live mode is on when the app is built and run with RDH_MODE=live. The demo is everything else. */
export const isLive = () => process.env.RDH_MODE === "live";

/** The public address, e.g. https://app.rdhcoaching.com. Used for links and the passkey/cookie origin. */
export function appUrl(): string {
  return (process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
}
export const secureCookies = () => appUrl().startsWith("https://");

/** Where check-in photos are kept on disk (a Docker volume on the homelab). */
export const mediaDir = () => process.env.MEDIA_DIR ?? "/data/media";

/** Europe/London date (YYYY-MM-DD) for "today", whatever the server's clock zone is. */
export function londonDate(d = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}
