"use client";

import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import "./coach.css";
import "./setup.css";
import "./updates.css";
import { CoachRail } from "./CoachRail";
import { Pressable } from "@/components/motion/primitives";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { spring } from "@/lib/motion/tokens";
import {
  announcementProblems, audienceLabel, audienceSize, BODY_MAX, fileProblems, fmtBytes, suggestWins, TITLE_MAX,
  type Audience, type CoachFile, type FromRhys,
} from "@/domain/coaching/broadcasts";
import { coachClients } from "@/prototype/fixtures";
import { CLIENT_FACTS } from "@/prototype/from-rhys";
import { deletePdf, demoPdfSize, openPdf, putPdf, resetFromRhys, useFromRhys } from "@/prototype/from-rhys-store";
import { useCoachSetup } from "@/prototype/setup-store";

const nameOf = (id: string) => coachClients.find((c) => c.id === id)?.name ?? id;
const fmtWhen = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const newId = (p: string) => `${p}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** Rhys's outbox: announcements, PDFs and wins worth a message. */
export function CoachUpdates() {
  const { emit } = useFeedback();
  const [data, setData, hydrated] = useFromRhys();
  const [setup] = useCoachSetup();
  const [toast, setToast] = useState<string | null>(null);
  const flash = (t: string) => { setToast(t); setTimeout(() => setToast((x) => (x === t ? null : x)), 2800); };

  const tierName = (id: string) => setup.tiers.find((t) => t.id === id)?.name ?? "Deleted tier";
  const label = (a: Audience) => audienceLabel(a, tierName, nameOf);
  const size = (a: Audience) => audienceSize(a, setup.clientTier);

  if (!hydrated) return <div className="cw cs cu"><CoachRail current="updates" /><main className="main" /></div>;

  const removeFile = async (f: CoachFile) => {
    await deletePdf(f.id);
    setData((d) => ({
      ...d,
      files: d.files.filter((x) => x.id !== f.id),
      announcements: d.announcements.map((a) => (a.fileId === f.id ? { ...a, fileId: undefined } : a)),
    }));
    flash(`${f.title} removed. Clients can't open it any more.`);
  };

  return (
    <div className="cw cs cu">
      <CoachRail current="updates" />
      <main className="main">
        <div className="mh">
          <div>
            <div className="label">Send out</div>
            <h1 className="d-xl" style={{ margin: "8px 0 0" }}>Announcements &amp; files</h1>
            <div className="sub">Send something to everyone, a tier, or a few clients. It shows on their Today screen until they&apos;ve read it.</div>
          </div>
          <button className="btn btn-ghost t-xs" onClick={() => { resetFromRhys(); flash("Demo reset"); }}>Reset demo</button>
        </div>

        <Composer data={data} setData={setData} size={size} flash={flash} />

        <section className="cu-sec" aria-label="Sent">
          <div className="cu-sec-head"><h2 className="d-m">Sent</h2></div>
          <ul className="cu-list">
            {data.announcements.map((a) => {
              const file = a.fileId ? data.files.find((f) => f.id === a.fileId) : undefined;
              return (
                <li key={a.id} className="cu-item">
                  <div>
                    <div className="cu-t">{a.title}{a.pinned && <span className="cs-tag req" style={{ marginLeft: 8 }}>Pinned</span>}</div>
                    <div className="cu-s">{fmtWhen(a.sentAt)} · {label(a.audience)} ({size(a.audience)}){file ? ` · ${file.title}` : ""}</div>
                  </div>
                  <div className="cs-acts">
                    <button onClick={() => { setData((d) => ({ ...d, announcements: d.announcements.map((x) => (x.id === a.id ? { ...x, pinned: !x.pinned } : x)) })); emit("selection"); }}>{a.pinned ? "Unpin" : "Pin"}</button>
                    <button onClick={() => { setData((d) => ({ ...d, announcements: d.announcements.filter((x) => x.id !== a.id) })); flash(`"${a.title}" taken down.`); }}>Take down</button>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>

        <Files data={data} setData={setData} size={size} label={label} flash={flash} onRemove={removeFile} />
      </main>

      <Wins data={data} setData={setData} flash={flash} />

      <AnimatePresence>
        {toast && <motion.div className="cs-toast" role="status" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 8 }} transition={spring.snap}>{toast}</motion.div>}
      </AnimatePresence>
    </div>
  );
}

type SetData = (next: FromRhys | ((s: FromRhys) => FromRhys)) => void;

function AudiencePicker({ value, onChange }: { value: Audience; onChange: (a: Audience) => void }) {
  const [setup] = useCoachSetup();
  const clientIds = Object.keys(setup.clientTier);
  const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  return (
    <div className="cu-aud">
      <div className="cu-seg" role="radiogroup" aria-label="Who gets it">
        {([["all", "Everyone"], ["tiers", "Tiers"], ["clients", "Clients"]] as const).map(([k, t]) => (
          <button key={k} type="button" role="radio" aria-checked={value.kind === k}
            onClick={() => onChange(k === "all" ? { kind: "all" } : k === "tiers" ? { kind: "tiers", tierIds: value.kind === "tiers" ? value.tierIds : [] } : { kind: "clients", clientIds: value.kind === "clients" ? value.clientIds : [] })}>
            {t}
          </button>
        ))}
      </div>
      {value.kind === "tiers" && (
        <div className="cu-picks">
          {setup.tiers.map((t) => (
            <label key={t.id} className="cu-pick"><input type="checkbox" checked={value.tierIds.includes(t.id)} onChange={() => onChange({ kind: "tiers", tierIds: toggle(value.tierIds, t.id) })} />{t.name}</label>
          ))}
        </div>
      )}
      {value.kind === "clients" && (
        <div className="cu-picks">
          {clientIds.map((id) => (
            <label key={id} className="cu-pick"><input type="checkbox" checked={value.clientIds.includes(id)} onChange={() => onChange({ kind: "clients", clientIds: toggle(value.clientIds, id) })} />{nameOf(id)}</label>
          ))}
        </div>
      )}
    </div>
  );
}

function Composer({ data, setData, size, flash }: { data: FromRhys; setData: SetData; size: (a: Audience) => number; flash: (t: string) => void }) {
  const { emit } = useFeedback();
  const [setup] = useCoachSetup();
  const [audience, setAudience] = useState<Audience>({ kind: "all" });
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [fileId, setFileId] = useState("");
  const [pinned, setPinned] = useState(false);
  const [tried, setTried] = useState(false);
  const problems = announcementProblems({ title, body, audience }, setup.clientTier);
  const n = size(audience);

  const send = () => {
    setTried(true);
    if (problems.length) { emit("warning"); return; }
    setData((d) => ({ ...d, announcements: [{ id: newId("a"), title: title.trim(), body: body.trim(), sentAt: new Date().toISOString(), audience, fileId: fileId || undefined, pinned }, ...d.announcements] }));
    emit("success");
    flash(`Sent to ${n} client${n === 1 ? "" : "s"}.`);
    setTitle(""); setBody(""); setFileId(""); setPinned(false); setTried(false);
  };

  return (
    <section className="cu-compose" aria-label="New announcement">
      <div className="cu-sec-head"><h2 className="d-m">New announcement</h2></div>
      <div className="cu-grid">
        <div className="cs-field wide"><span>Who gets it</span><AudiencePicker value={audience} onChange={setAudience} /></div>
        <label className="cs-field wide"><span>Title</span>
          <input value={title} maxLength={TITLE_MAX + 20} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Christmas opening hours" />
        </label>
        <label className="cs-field wide"><span>Message <em className="cu-count">{body.length}/{BODY_MAX}</em></span>
          <textarea value={body} rows={6} onChange={(e) => setBody(e.target.value)} placeholder="Write it like you'd text them." />
        </label>
        <label className="cs-field"><span>Attach a file</span>
          <select value={fileId} onChange={(e) => setFileId(e.target.value)}>
            <option value="">No file</option>
            {data.files.map((f) => <option key={f.id} value={f.id}>{f.title}</option>)}
          </select>
        </label>
        <label className="cs-check cu-pin"><input type="checkbox" checked={pinned} onChange={(e) => setPinned(e.target.checked)} />Pin it to the top of their Today screen until they&apos;ve read it</label>
      </div>
      {tried && problems.length > 0 && <ul className="cu-problems" role="alert">{problems.map((p) => <li key={p}>{p}</li>)}</ul>}
      <div className="cu-go">
        <span className="t-xs muted">{fileId ? "Anyone who gets this can open the file too." : ""}</span>
        <Pressable className="btn btn-accent" feedback={null} onClick={send}>Send to {n} client{n === 1 ? "" : "s"}</Pressable>
      </div>
    </section>
  );
}

type Staged = { bytes: ArrayBuffer; fileName: string; sizeBytes: number; head: Uint8Array };

function Files({ data, setData, size, label, flash, onRemove }: { data: FromRhys; setData: SetData; size: (a: Audience) => number; label: (a: Audience) => string; flash: (t: string) => void; onRemove: (f: CoachFile) => void }) {
  const { emit } = useFeedback();
  const [staged, setStaged] = useState<Staged | null>(null);
  const [title, setTitle] = useState("");
  const [note, setNote] = useState("");
  const [audience, setAudience] = useState<Audience>({ kind: "all" });
  const [error, setError] = useState<string[]>([]);
  const problems = staged ? fileProblems({ head: staged.head, sizeBytes: staged.sizeBytes, title }) : [];

  const choose = async (file: File | undefined) => {
    if (!file) return;
    const bytes = await file.arrayBuffer();
    const s = { bytes, fileName: file.name, sizeBytes: file.size, head: new Uint8Array(bytes.slice(0, 8)) };
    const bad = fileProblems({ ...s, title: "x" });
    if (bad.length) { setError(bad); setStaged(null); emit("warning"); return; }
    setError([]);
    setStaged(s);
    setTitle(file.name.replace(/\.pdf$/i, "").replace(/[-_]+/g, " ").trim());
  };

  const add = async () => {
    if (!staged || problems.length) return;
    const id = newId("f");
    await putPdf(id, staged.bytes);
    setData((d) => ({ ...d, files: [{ id, title: title.trim(), note: note.trim() || undefined, fileName: staged.fileName, sizeBytes: staged.sizeBytes, addedAt: new Date().toISOString(), audience }, ...d.files] }));
    emit("success");
    flash(`${title.trim()} is up. ${size(audience)} client${size(audience) === 1 ? "" : "s"} can open it.`);
    setStaged(null); setTitle(""); setNote(""); setAudience({ kind: "all" });
  };

  return (
    <section className="cu-sec" aria-label="Files">
      <div className="cu-sec-head">
        <h2 className="d-m">Files</h2>
        <label className="btn btn-line cu-upload">
          Add a PDF
          <input type="file" accept="application/pdf,.pdf" aria-label="Choose a PDF" onChange={(e) => { void choose(e.target.files?.[0]); e.target.value = ""; }} />
        </label>
      </div>
      <p className="t-xs dim" style={{ margin: "0 0 10px" }}>PDFs only, up to 20MB. Clients open them in their phone&apos;s own viewer.</p>
      {error.length > 0 && <ul className="cu-problems" role="alert">{error.map((p) => <li key={p}>{p}</li>)}</ul>}
      {staged && (
        <div className="cu-stage">
          <div className="cu-stage-file"><span className="cu-pdf">PDF</span>{staged.fileName} · {fmtBytes(staged.sizeBytes)}</div>
          <div className="cu-grid">
            <label className="cs-field"><span>Name clients see</span><input value={title} onChange={(e) => setTitle(e.target.value)} /></label>
            <label className="cs-field"><span>Note (optional)</span><input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. For when you're away" /></label>
            <div className="cs-field wide"><span>Who can open it</span><AudiencePicker value={audience} onChange={setAudience} /></div>
          </div>
          {problems.length > 0 && <ul className="cu-problems">{problems.map((p) => <li key={p}>{p}</li>)}</ul>}
          <div className="cu-go">
            <button className="btn btn-ghost" onClick={() => setStaged(null)}>Cancel</button>
            <Pressable className="btn btn-accent" feedback={null} disabled={problems.length > 0} onClick={() => void add()}>Add file</Pressable>
          </div>
        </div>
      )}
      <ul className="cu-list">
        {data.files.map((f) => (
          <li key={f.id} className="cu-item">
            <span className="cu-pdf">PDF</span>
            <div>
              <div className="cu-t">{f.title}</div>
              <div className="cu-s">{fmtBytes(f.sizeBytes || demoPdfSize(f.id))} · {label(f.audience)} ({size(f.audience)}){f.note ? ` · ${f.note}` : ""}</div>
            </div>
            <div className="cs-acts">
              <button onClick={() => { const w = window.open("", "_blank"); if (w) w.opener = null; void openPdf(f.id, w); }}>Open</button>
              <button onClick={() => void onRemove(f)}>Remove</button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Wins({ data, setData, flash }: { data: FromRhys; setData: SetData; flash: (t: string) => void }) {
  const { emit } = useFeedback();
  const suggestions = useMemo(() => CLIENT_FACTS.flatMap(suggestWins).filter((s) => !data.handled.includes(s.key)), [data.handled]);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const sent = [...data.wins].sort((a, b) => b.sentAt.localeCompare(a.sentAt)).slice(0, 6);

  const send = (key: string, clientId: string, kind: (typeof suggestions)[number]["kind"], text: string) => {
    if (!text.trim()) return;
    setData((d) => ({ ...d, wins: [{ id: newId("w"), clientId, kind, text: text.trim(), sentAt: new Date().toISOString() }, ...d.wins], handled: [...d.handled, key] }));
    emit("success");
    flash(`Sent to ${nameOf(clientId).split(" ")[0]}.`);
  };
  const skip = (key: string) => { setData((d) => ({ ...d, handled: [...d.handled, key] })); emit("confirm"); };

  return (
    <aside className="cs-preview cu-wins" aria-label="Wins worth a message">
      <div className="label" style={{ marginBottom: 4 }}>Wins worth a message</div>
      <p className="t-xs dim" style={{ margin: "0 0 14px" }}>Picked from their logs: PRs, milestones, weeks on plan, strength since they started. Never for training extra or a lower weight. Edit it so it sounds like you, then send or skip.</p>
      {suggestions.length === 0 && <p className="t-s muted">Nothing new. You&apos;re up to date.</p>}
      <ul className="cu-wl">
        {suggestions.map((s) => {
          const text = edits[s.key] ?? s.text;
          return (
            <li key={s.key} className="cu-win">
              <div className="cu-win-who"><b>{nameOf(s.clientId)}</b><span className="cs-tag">{s.why}</span></div>
              <textarea value={text} rows={3} aria-label={`Message to ${nameOf(s.clientId)}`} onChange={(e) => setEdits((x) => ({ ...x, [s.key]: e.target.value }))} />
              <div className="cu-win-go">
                <button className="btn btn-ghost" onClick={() => skip(s.key)}>Skip</button>
                <Pressable className="btn btn-accent" feedback={null} disabled={!text.trim()} onClick={() => send(s.key, s.clientId, s.kind, text)}>Send</Pressable>
              </div>
            </li>
          );
        })}
      </ul>
      {sent.length > 0 && (
        <>
          <div className="label" style={{ margin: "22px 0 8px" }}>Sent</div>
          <ul className="cu-sent">
            {sent.map((w) => <li key={w.id}><b>{nameOf(w.clientId).split(" ")[0]}</b> · {fmtWhen(w.sentAt)}<div>{w.text}</div></li>)}
          </ul>
        </>
      )}
    </aside>
  );
}
