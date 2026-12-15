"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { useSafeTransition } from "@/components/feedback/useSafeTransition";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { useToast } from "@/components/feedback/Toast";
import { addSignupsAction, makeGroupLinksAction, saveInviteMessageAction } from "@/server/actions/coach";
import { DEFAULT_INVITE_MESSAGE, INVITE_MESSAGE_MAX, fillInviteMessage, parseSignups, wordingProblems } from "@/domain/coaching/group-logins";

interface Link { id: string; name: string; email: string; link: string }

/** Add paid people in one go, then make each one's login link and a message to send (Rhys sends it himself). */
export function GroupLogins({ groupId, groupName, tiers, message, waiting }: { groupId: string; groupName: string; tiers: { id: string; name: string }[]; message: string; waiting: number }) {
  const router = useRouter();
  const { emit } = useFeedback();
  const toast = useToast();
  const [busy, start] = useSafeTransition();
  const [paste, setPaste] = useState("");
  const [tier, setTier] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [text, setText] = useState(message || DEFAULT_INVITE_MESSAGE);
  const [saved, setSaved] = useState<string | null>(null);
  const [links, setLinks] = useState<Link[]>([]);
  const parsed = useMemo(() => parseSignups(paste), [paste]);
  const warn = useMemo(() => wordingProblems(text), [text]);

  const add = () => {
    if (!parsed.people.length) { setMsg({ ok: false, text: "Paste a name and an email on each line." }); return; }
    if (parsed.problems.length) { emit("warning"); setMsg({ ok: false, text: "Fix these lines first." }); return; }
    emit("confirm");
    start(async () => {
      const r = await addSignupsAction(groupId, parsed.people, tier || null).catch(() => ({ ok: false as const, error: "That didn't save. Try again." }));
      if (!r.ok) { setMsg({ ok: false, text: r.error }); return; }
      toast({ title: `${r.created + r.reused} in ${groupName}`, body: `${r.created} new, ${r.reused} already your clients. Nobody's been emailed.` });
      setPaste(""); setMsg(null);
      router.refresh();
    });
  };
  const saveMsg = () => {
    emit("confirm");
    start(async () => {
      const r = await saveInviteMessageAction(groupId, text === DEFAULT_INVITE_MESSAGE ? "" : text).catch(() => ({ ok: false as const, error: "That didn't save. Try again." }));
      setSaved(r.ok ? "Saved." : r.error);
    });
  };
  const make = () => {
    emit("confirm");
    start(async () => {
      const r = await makeGroupLinksAction(groupId).catch(() => ({ error: "That didn't work. Try again." }));
      if ("error" in r) { setMsg({ ok: false, text: r.error }); return; }
      setLinks(r.links);
      setMsg(r.skipped.length ? { ok: false, text: `No email on file for ${r.skipped.join(", ")}.` } : null);
    });
  };
  const copy = async (l: Link) => {
    const body = fillInviteMessage(text, l.name, l.link);
    try { await navigator.clipboard.writeText(body); toast({ title: `Copied for ${l.name}`, body: "Paste it into your email or message." }); }
    catch { setMsg({ ok: false, text: "Couldn't copy. Use Open email instead." }); }
  };

  return (
    <>
      <section className="lv-sec">
        <h2 className="d-md">Add paid clients</h2>
        <form className="gp-form" onSubmit={(e) => { e.preventDefault(); add(); }}>
          <label>Paste them in <span className="gp-hint">One per line: first name, then email. Copy from your Stripe list or sheet</span>
            <textarea value={paste} onChange={(e) => { setPaste(e.target.value); setMsg(null); }} placeholder={"Jess, jess@example.com\nBob, bob@example.com"} style={{ minHeight: 140 }} />
          </label>
          {tiers.length > 0 && (
            <label>Tier for new people
              <select value={tier} onChange={(e) => setTier(e.target.value)}>
                <option value="">No tier yet</option>
                {tiers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </label>
          )}
          {paste.trim() && <p className="muted">{parsed.people.length} {parsed.people.length === 1 ? "person" : "people"} ready{parsed.problems.length ? "" : "."}</p>}
          {parsed.problems.length > 0 && <ul className="gp-err" role="alert">{parsed.problems.map((p) => <li key={p}>{p}</li>)}</ul>}
          <div className="lv-acts">
            <button className="btn btn-accent" disabled={busy || !parsed.people.length}>{busy ? "Adding" : `Add ${parsed.people.length || ""} to ${groupName}`.replace("  ", " ")}</button>
            {msg && <span className={msg.ok ? "gp-ok" : "gp-err"} role="alert">{msg.text}</span>}
          </div>
          <p className="muted">Anyone who's already your client is added as they are. New people haven't joined yet and nobody's emailed.</p>
        </form>
      </section>

      <section className="lv-sec">
        <h2 className="d-md">Login messages <span className="gp-n">{waiting} not joined yet</span></h2>
        <div className="gp-form">
          <label>Your welcome message <span className="gp-hint">{"{name}"} and {"{link}"} are filled in for each person</span>
            <textarea value={text} maxLength={INVITE_MESSAGE_MAX} onChange={(e) => { setText(e.target.value); setSaved(null); }} style={{ minHeight: 220 }} />
          </label>
          {warn.length > 0 && <ul className="muted" aria-label="Wording to check">{warn.map((w) => <li key={w}>{w}</li>)}</ul>}
          <div className="lv-acts">
            <button type="button" className="btn btn-line btn-sm" onClick={saveMsg} disabled={busy}>Save message</button>
            {saved && <span className="gp-ok" role="status">{saved}</span>}
          </div>
          <div className="lv-acts">
            <button type="button" className="btn btn-accent" onClick={make} disabled={busy || waiting === 0}>{waiting === 0 ? "Everyone has joined" : `Make ${waiting} login link${waiting === 1 ? "" : "s"}`}</button>
          </div>
          <p className="muted">Each link works once and runs out in 7 days. Making new ones replaces the old ones. Do this close to when you send them.</p>
        </div>
        {links.length > 0 && (
          <ul className="gp-list" aria-label="Login messages to send">
            {links.map((l) => (
              <li key={l.id} className="lv-row" style={{ display: "grid", gap: 8, padding: "12px 0" }}>
                <span><span className="t">{l.name}</span> <span className="s">{l.email}</span></span>
                <span className="lv-acts">
                  <button type="button" className="btn btn-line btn-sm" onClick={() => copy(l)}>Copy message</button>
                  <a className="btn btn-ghost btn-sm" href={`mailto:${encodeURIComponent(l.email)}?subject=${encodeURIComponent(`Welcome to ${groupName}`)}&body=${encodeURIComponent(fillInviteMessage(text, l.name, l.link))}`}>Open email</a>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
