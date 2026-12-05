/**
 * Exercise demo media. Rhys pastes a link or uploads his own video. We never scrape or
 * re-host other people's videos: YouTube and Vimeo play through their own privacy-enhanced
 * embeds, loaded only when the client taps, and anything else opens in a new tab.
 */
export type Demo =
  | { kind: "youtube"; id: string; start?: number; url: string }
  | { kind: "vimeo"; id: string; url: string }
  | { kind: "video"; src: string } // own upload (R2 signed URL in production)
  | { kind: "link"; url: string; host: string };

export function parseDemoUrl(raw: string): Demo | null {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return null;
  }
  if (u.protocol !== "https:") return null;
  const host = u.hostname.replace(/^www\.|^m\./, "");
  const t = Number(u.searchParams.get("t")?.replace(/s$/, "") ?? u.searchParams.get("start") ?? NaN);
  const start = Number.isFinite(t) && t > 0 ? Math.floor(t) : undefined;
  const yt = (id: string | null | undefined) => (id && /^[\w-]{11}$/.test(id) ? { kind: "youtube" as const, id, start, url: u.toString() } : null);
  if (host === "youtu.be") return yt(u.pathname.slice(1));
  if (host === "youtube.com" || host === "youtube-nocookie.com") {
    if (u.pathname === "/watch") return yt(u.searchParams.get("v"));
    const m = u.pathname.match(/^\/(?:shorts|embed|live)\/([\w-]{11})/);
    return yt(m?.[1]);
  }
  if (host === "vimeo.com") {
    const m = u.pathname.match(/^\/(\d+)/);
    return m ? { kind: "vimeo", id: m[1]!, url: u.toString() } : null;
  }
  if (/\.(mp4|webm|mov)$/i.test(u.pathname)) return { kind: "video", src: u.toString() };
  return { kind: "link", url: u.toString(), host };
}

export function embedSrc(d: Demo): string | null {
  if (d.kind === "youtube") return `https://www.youtube-nocookie.com/embed/${d.id}?rel=0&modestbranding=1&playsinline=1${d.start ? `&start=${d.start}` : ""}`;
  if (d.kind === "vimeo") return `https://player.vimeo.com/video/${d.id}?dnt=1`;
  return null;
}
