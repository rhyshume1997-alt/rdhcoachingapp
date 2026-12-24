/**
 * Loom videos Rhys sends with a check-in reply. Rhys pastes a share link; we keep only the embed
 * URL, built from the video id, so nothing else from the pasted link is ever stored or loaded.
 *
 * The rules, checked again by Postgres on checkin.reply_extras:
 *  - https only, no username, password or port;
 *  - the host is exactly loom.com or www.loom.com (so loom.com.evil.com and the like are refused);
 *  - the path is /share/<id> or /embed/<id>, where a share link may have the video's title in front
 *    of the id ("/share/Week-6-check-in-<id>"). The id is Loom's 32-character hex id.
 *
 * The client's phone loads nothing from Loom until they tap play.
 */

export interface LoomVideo {
  id: string;
  /** what's stored and what the player loads after the tap */
  embed: string;
  /** "Open in Loom" */
  share: string;
}

export const LOOM_HOSTS = ["loom.com", "www.loom.com"] as const;
/** The only shape that's stored. Postgres checks the same pattern. */
export const LOOM_EMBED_RE = /^https:\/\/www\.loom\.com\/embed\/[0-9a-f]{32}$/;
export const LOOM_ERROR = "That's not a Loom link. Paste the share link from Loom, like https://www.loom.com/share/…";

const fromId = (id: string): LoomVideo => ({ id, embed: `https://www.loom.com/embed/${id}`, share: `https://www.loom.com/share/${id}` });

export function parseLoomUrl(raw: string): LoomVideo | null {
  const s = raw.trim();
  if (!s || s.length > 500 || /\s/.test(s)) return null;
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || u.username || u.password || u.port) return null;
  if (!(LOOM_HOSTS as readonly string[]).includes(u.hostname)) return null;
  const m = u.pathname.match(/^\/(share|embed)\/([A-Za-z0-9-]+)\/?$/);
  if (!m) return null;
  const seg = m[2]!;
  // embed links are the bare id; share links can have the title in front of it
  const id = (m[1] === "embed" ? seg.match(/^([0-9a-fA-F]{32})$/) : seg.match(/^(?:[A-Za-z0-9-]*-)?([0-9a-fA-F]{32})$/))?.[1];
  return id ? fromId(id.toLowerCase()) : null;
}

/** A stored embed URL back to the video, or null if it isn't one we'd have stored. */
export function loomFromEmbed(embed: unknown): LoomVideo | null {
  if (typeof embed !== "string" || !LOOM_EMBED_RE.test(embed)) return null;
  return fromId(embed.slice(embed.lastIndexOf("/") + 1));
}

/** What the iframe loads once the client taps play, from a second in if there is one. */
export const loomPlayerSrc = (v: LoomVideo, at = 0) => `${v.embed}?hide_owner=true&hide_title=true&autoplay=1${at > 0 ? `&t=${Math.floor(at)}` : ""}`;
