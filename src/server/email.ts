import "server-only";

/**
 * Email through Resend (https://resend.com). Only two kinds go out: an invite link and a one-time
 * sign-in link. No health data ever goes in an email: no weights, check-ins, food or photos.
 *
 * Needs RESEND_API_KEY and EMAIL_FROM (an address on a domain verified in Resend, e.g.
 * "Rhys at RDH Coaching <app@rdhcoaching.com>"). Without them nothing is sent and the caller
 * falls back to the copy/WhatsApp link. Every send carries an idempotency key, so a retry
 * can't send the same email twice.
 */

export type EmailResult = { ok: true; id: string } | { ok: false; reason: "not configured" | "refused" | "unreachable"; detail?: string };

export interface Email {
  to: string;
  subject: string;
  text: string;
  html: string;
  /** Same key, same email: Resend drops repeats for 24 hours. */
  idempotencyKey: string;
}

export const emailConfigured = () => Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_FROM);

const ENDPOINT = "https://api.resend.com/emails";

export async function sendEmail(e: Email, fetcher: typeof fetch = fetch): Promise<EmailResult> {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  if (!key || !from) return { ok: false, reason: "not configured" };
  if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(e.to)) return { ok: false, reason: "refused", detail: "bad address" };
  let res: Response;
  try {
    res = await fetcher(ENDPOINT, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "Idempotency-Key": e.idempotencyKey.slice(0, 256) },
      body: JSON.stringify({ from, to: [e.to], subject: e.subject, text: e.text, html: e.html, ...(process.env.EMAIL_REPLY_TO ? { reply_to: process.env.EMAIL_REPLY_TO } : {}) }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch (err) {
    return { ok: false, reason: "unreachable", detail: err instanceof Error ? err.name : "error" };
  }
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    // Never log the address or the link. The status and Resend's error name are enough.
    const name = /"name"\s*:\s*"([a-z_]+)"/.exec(body)?.[1];
    return { ok: false, reason: "refused", detail: `${res.status}${name ? ` ${name}` : ""}` };
  }
  const json = (await res.json().catch(() => ({}))) as { id?: string };
  return { ok: true, id: json.id ?? "" };
}

/* ------------------------------ the emails ------------------------------ */

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Plain, light, no images or tracking. Inline styles only (email clients drop <style>). */
function layout(lines: string[], link: string, button: string, foot: string): string {
  const p = (t: string) => `<p style="margin:0 0 14px;font:16px/1.5 -apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#25221E">${esc(t)}</p>`;
  return `<!doctype html><html><body style="margin:0;padding:24px;background:#F6F1E9">
<div style="max-width:480px;margin:0 auto;background:#FFFDF9;border:1px solid #E3DCD1;border-radius:8px;padding:24px">
<p style="margin:0 0 18px;font:600 13px/1 -apple-system,Segoe UI,Helvetica,Arial,sans-serif;letter-spacing:.12em;color:#5D574E">RDH COACHING</p>
${lines.map(p).join("\n")}
<p style="margin:20px 0"><a href="${esc(link)}" style="display:inline-block;background:#6A93D5;color:#0E1B30;text-decoration:none;font:600 16px/1 -apple-system,Segoe UI,Helvetica,Arial,sans-serif;padding:14px 20px;border-radius:6px">${esc(button)}</a></p>
<p style="margin:0 0 14px;font:13px/1.5 -apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#5D574E">Or paste this into your browser:<br><span style="word-break:break-all">${esc(link)}</span></p>
<p style="margin:0;font:13px/1.5 -apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#5D574E">${esc(foot)}</p>
</div></body></html>`;
}

export function inviteEmail(name: string, link: string, idempotencyKey: string, to: string): Email {
  const first = name.trim().split(/\s+/)[0] || "there";
  const lines = [`Hi ${first},`, "Rhys has set you up on the RDH app. Tap below to join. You won't need a password."];
  const foot = "The link works once and runs out in 7 days. If it's run out, ask Rhys for a new one.";
  return {
    to, idempotencyKey,
    subject: "Your link to the RDH app",
    text: `${lines.join("\n\n")}\n\n${link}\n\n${foot}\n`,
    html: layout(lines, link, "Join the app", foot),
  };
}

export function signInEmail(link: string, idempotencyKey: string, to: string): Email {
  const lines = ["Here's your link to sign in to the RDH app."];
  const foot = "It works once, for 15 minutes. If you didn't ask for it, you can ignore this email.";
  return {
    to, idempotencyKey,
    subject: "Sign in to the RDH app",
    text: `${lines.join("\n\n")}\n\n${link}\n\n${foot}\n`,
    html: layout(lines, link, "Sign in", foot),
  };
}

/**
 * A reminder by email, for someone without notifications on, where Rhys allows it. The words are
 * Rhys's automation text, already checked for health data.
 */
export function reminderEmail(title: string, body: string, link: string, idempotencyKey: string, to: string): Email {
  const foot = "You can change which reminders you get in the app, under Reminders.";
  return {
    to, idempotencyKey: `reminder:${idempotencyKey}`.slice(0, 256),
    subject: title,
    text: `${body}\n\n${link}\n\n${foot}\n`,
    html: layout([body], link, "Open the app", foot),
  };
}

/** Confirms a notice given in the app. Dates only: nothing about training or health. */
export function noticeEmail(endsOn: string, link: string, idempotencyKey: string, to: string): Email {
  const lines = [`Your coaching ends on ${endsOn}, and there are no more payments after that. Rhys has been told.`, "Changed your mind? You can keep it going from the app, under Plan and payments, any time before then."];
  const foot = "You got this because you ended your coaching in the app.";
  return {
    to, idempotencyKey: `notice:${idempotencyKey}`.slice(0, 256),
    subject: "Your coaching ends on " + endsOn,
    text: `${lines.join("\n\n")}\n\n${link}\n\n${foot}\n`,
    html: layout(lines, link, "Open Plan and payments", foot),
  };
}
