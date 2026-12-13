"use client";

import { useSafeTransition } from "@/components/feedback/useSafeTransition";
import { useConfirm } from "@/components/ui/Confirm";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { useToast } from "@/components/feedback/Toast";
import { sourceWords, type SourceRef, type TargetBody, type TemplateKind, type TemplateUsage } from "@/domain/coaching/templates";
import {
  archiveTemplateAction, createTemplateAction, discardTargetDraftAction, duplicateTemplateAction, publishTargetDraftAction,
  saveClientAsTemplateAction, saveTargetTemplateAction, saveTemplateMetaAction, startFromTemplateAction,
} from "@/server/actions/templates";
import "./templates.css";

const hrefOf = (kind: TemplateKind, id: string) => `/rhys/templates/${kind === "programme" ? "programme" : "food"}/${id}`;

/** A new template: a name and what kind. It opens straight away so Rhys can fill it in. */
export function NewTemplate() {
  const router = useRouter();
  const { emit } = useFeedback();
  const [name, setName] = useState("");
  const [kind, setKind] = useState<TemplateKind>("programme");
  const [pending, start] = useSafeTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <form className="lv-card lv-narrow lv-panel" aria-label="New template" onSubmit={(e) => {
      e.preventDefault();
      start(async () => {
        const r = await createTemplateAction(kind, name);
        if (!r.ok) { emit("warning"); setError(r.error); return; }
        emit("confirm");
        router.push(hrefOf(kind, r.id));
      });
    }}>
      <div className="lv-fields">
        <label>Name<input value={name} onChange={(e) => { setName(e.target.value); setError(null); }} maxLength={80} required autoFocus placeholder="Hybrid – 4 day" /></label>
        <label>What it is
          <select value={kind} onChange={(e) => setKind(e.target.value as TemplateKind)}>
            <option value="programme">Programme</option>
            <option value="targets">Food targets</option>
          </select>
        </label>
      </div>
      <div className="lv-acts" style={{ marginTop: 12 }}>
        <button className="btn btn-accent" disabled={pending || !name.trim()}>{pending ? "Making it…" : "Make template"}</button>
        <Link className="btn btn-ghost" href="/rhys/templates">Cancel</Link>
        {error && <span className="lv-msg err">{error}</span>}
      </div>
    </form>
  );
}

/** Name and Rhys's own note, then copy or archive. */
export function TemplateDetails({ kind, id, name, note, archived }: { kind: TemplateKind; id: string; name: string; note: string; archived: boolean }) {
  const [ask, confirmNode] = useConfirm();
  const router = useRouter();
  const { emit } = useFeedback();
  const toast = useToast();
  const [n, setN] = useState(name);
  const [t, setT] = useState(note);
  const [pending, start] = useSafeTransition();
  const [error, setError] = useState<string | null>(null);
  const dirty = n !== name || t !== note;
  return (
    <div className="lv-card lv-narrow">
      {confirmNode}
      <div className="lv-fields" style={{ gridTemplateColumns: "1fr" }}>
        <label>Name<input value={n} maxLength={80} onChange={(e) => { setN(e.target.value); setError(null); }} /></label>
        <label>Note for you<textarea value={t} maxLength={500} style={{ minHeight: 80 }} placeholder="Who it's for, what to watch. Only you see this." onChange={(e) => { setT(e.target.value); setError(null); }} /></label>
      </div>
      <div className="lv-acts" style={{ marginTop: 12 }}>
        <button className="btn btn-line btn-sm" disabled={pending || !dirty} onClick={() => start(async () => {
          const r = await saveTemplateMetaAction(kind, id, n, t);
          if (!r.ok) { emit("warning"); setError(r.error); return; }
          emit("confirm"); toast({ title: "Saved", body: "Name and note updated." }); router.refresh();
        })}>Save name and note</button>
        <button className="btn btn-ghost btn-sm" disabled={pending} onClick={() => start(async () => {
          const r = await duplicateTemplateAction(kind, id);
          if (!r.ok) { emit("warning"); setError(r.error); return; }
          emit("confirm"); toast({ title: "Copy made", body: "You're looking at the copy now." }); router.push(r.href);
        })}>Make a copy</button>
        <button className="btn btn-ghost btn-sm" disabled={pending} onClick={async () => {
          if (!archived && !(await ask({ title: "Archive this template?", body: "It comes off the list and can't be applied. Clients keep what they've got, and you can bring it back.", yes: "Archive it", no: "Keep it" }))) return;
          start(async () => {
            const r = await archiveTemplateAction(kind, id, !archived);
            if (!r.ok) { emit("warning"); setError("Couldn't do that."); return; }
            emit("confirm"); toast({ title: archived ? "Brought back" : "Archived", body: archived ? "You can apply it again." : "Clients keep what they've got." }); router.refresh();
          });
        }}>{archived ? "Bring it back" : "Archive"}</button>
        {error && <span className="lv-msg err">{error}</span>}
      </div>
    </div>
  );
}

/** Everyone on a template, with a link to each one's page to check a draft or a change. */
export function TemplateUsers({ kind, usage, version }: { kind: TemplateKind; usage: TemplateUsage; version: number }) {
  if (!usage.clients.length) return <p className="sub">Nobody&apos;s on it yet.</p>;
  return (
    <div className="lv-list-top">
      {usage.clients.map((c) => (
        <Link key={c.clientId} href={`/rhys/clients/${c.clientId}${kind === "programme" ? "/programme" : ""}`} prefetch={false} className="lv-row">
          <div>
            <div className="t">{c.name}</div>
            <div className="s">{c.version != null ? `On v${c.version}${c.older ? `, v${version} is out` : ""}` : "Not published yet"}</div>
          </div>
          <span style={{ display: "flex", gap: 6 }}>
            {c.edited && <span className="chip attention">Changed since</span>}
            {c.older && <span className="chip">Older version</span>}
            {c.draft && <span className="chip accent">Draft to check</span>}
          </span>
        </Link>
      ))}
    </div>
  );
}

const DAY_ROWS = [["training", "Training day"], ["rest", "Rest day"]] as const;
const FIELDS = [["daysPerWeek", "days a week"], ["proteinG", "protein, grams"], ["carbsG", "carbs, grams"], ["fatG", "fat, grams"]] as const;
const kcal = (d: TargetBody["training"]) => d.proteinG * 4 + d.carbsG * 4 + d.fatG * 9;

/** The same day-type grid as a client's targets, read-only when `onChange` is left out. */
export function TargetGrid({ t, onChange, label = "Food targets" }: { t: TargetBody; onChange?: (t: TargetBody) => void; label?: string }) {
  return (
    <div className="tg-grid" role="group" aria-label={label}>
      <span className="th">Day</span><span className="th">Days/wk</span><span className="th">P (g)</span><span className="th">C (g)</span><span className="th">F (g)</span><span className="th kcal">kcal</span>
      {DAY_ROWS.map(([k, name]) => (
        <div key={k} style={{ display: "contents" }}>
          <span className="day">{name}</span>
          {FIELDS.map(([f, what]) => onChange
            ? <input key={f} className="num" inputMode="numeric" aria-label={`${name}: ${what}`} value={t[k][f]} onChange={(e) => onChange({ ...t, [k]: { ...t[k], [f]: Number(e.target.value.replace(/\D/g, "")) } })} />
            : <span key={f} className="num">{t[k][f]}</span>)}
          <span className="kcal num">{kcal(t[k]).toLocaleString("en-GB")}</span>
        </div>
      ))}
    </div>
  );
}

export function TargetTemplateEditor({ id, initial, version, archived }: { id: string; initial: TargetBody; version: number | null; archived: boolean }) {
  const router = useRouter();
  const { emit } = useFeedback();
  const toast = useToast();
  const [t, setT] = useState(initial);
  const [pending, start] = useSafeTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="lv-card" style={{ maxWidth: 640 }}>
      <TargetGrid t={t} onChange={archived ? undefined : (x) => { setT(x); setError(null); }} />
      {!archived && (
        <div className="lv-acts" style={{ marginTop: 14 }}>
          <button className="btn btn-accent" disabled={pending} onClick={() => start(async () => {
            const r = await saveTargetTemplateAction(id, t);
            if (!r.ok) { emit("warning"); setError(r.error); return; }
            emit("success");
            toast(r.unchanged ? { title: `Still v${r.version}`, body: "Nothing's changed since you last saved it." } : { title: `Saved as v${r.version}`, body: "Clients get it when you apply it." });
            router.refresh();
          })}>{`Save as v${(version ?? 0) + 1}`}</button>
          {error && <span className="lv-msg err">{error}</span>}
        </div>
      )}
    </div>
  );
}

/**
 * The strip above a client's programme editor: where it came from ("From Hybrid – 4 day, v3"),
 * whether it's been changed since, and the two ways in and out of templates.
 */
export function ClientTemplateBar({ clientId, name, origin, choices, canCopy, programmeName }: {
  clientId: string; name: string; canCopy: boolean; programmeName: string;
  origin: { published: { source: SourceRef; edited: boolean; latest: number } | null; draft: { id: string; source: SourceRef | null } | null } | null;
  choices: { id: string; name: string; version: number }[];
}) {
  const [askBar, confirmBar] = useConfirm();
  const router = useRouter();
  const { emit } = useFeedback();
  const toast = useToast();
  const [pick, setPick] = useState(choices[0]?.id ?? "");
  const [copying, setCopying] = useState(false);
  const [copyName, setCopyName] = useState(programmeName);
  const [made, setMade] = useState<string | null>(null);
  const [pending, start] = useSafeTransition();
  const [error, setError] = useState<string | null>(null);
  const pub = origin?.published;
  const draft = origin?.draft;
  return (
    <div className="lv-card org" aria-label="Templates" role="region">
      {confirmBar}
      <div className="from">
        {pub ? <><b>{sourceWords(pub.source)}</b>{pub.edited && <span className="chip attention" style={{ marginLeft: 8 }}>Changed since</span>}{pub.latest > pub.source.version && <> · <Link className="lv-link" href={`/rhys/templates/programme/${pub.source.templateId}`}>v{pub.latest} is out</Link></>}</>
          : <>Written for {name}, not from a template.</>}
        {draft?.source && <div className="t-xs" style={{ marginTop: 4 }}>The draft is {sourceWords(draft.source).replace(/^From/, "from")}.</div>}
      </div>
      <div className="org-acts">
        {!copying && (
          <>
            {choices.length > 0 ? (
              <>
                <select aria-label="Template" value={pick} onChange={(e) => setPick(e.target.value)}>
                  {choices.map((c) => <option key={c.id} value={c.id}>{c.name} (v{c.version})</option>)}
                </select>
                <button className="btn btn-line btn-sm" disabled={pending || !pick} onClick={async () => {
                  if (draft && !(await askBar({ title: "Replace the draft?", body: `This replaces the draft you've got for ${name}. Nothing changes for ${name} until you publish.`, yes: "Replace the draft", no: "Keep my draft" }))) return;
                  start(async () => {
                    const r = await startFromTemplateAction(clientId, pick);
                    if (!r.ok) { emit("warning"); setError(r.error); return; }
                    emit("confirm");
                    toast({ title: "Loaded into the draft", body: `Nothing changes for ${name} until you publish.` });
                    // a fresh ?loaded= remounts the editor with the new draft
                    router.replace(`/rhys/clients/${clientId}/programme?loaded=${Date.now()}`);
                  });
                }}>Start from a template</button>
              </>
            ) : <Link className="lv-link t-xs" href="/rhys/templates">No templates yet</Link>}
            {canCopy && <button className="btn btn-ghost btn-sm" disabled={pending} onClick={() => { setCopying(true); setMade(null); }}>Save as a template</button>}
          </>
        )}
        {copying && (
          <form style={{ display: "contents" }} onSubmit={(e) => {
            e.preventDefault();
            start(async () => {
              const r = await saveClientAsTemplateAction(clientId, copyName);
              if (!r.ok) { emit("warning"); setError(r.error); return; }
              emit("confirm");
              toast({ title: "Template made", body: `A copy of ${name}'s programme. Their own stays as it is.` });
              setMade(r.href); setCopying(false);
            });
          }}>
            <input aria-label="Template name" value={copyName} maxLength={80} onChange={(e) => setCopyName(e.target.value)} autoFocus />
            <button className="btn btn-accent btn-sm" disabled={pending || !copyName.trim()}>Save template</button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setCopying(false)}>Cancel</button>
          </form>
        )}
        {made && <Link className="lv-link t-xs" href={made}>Open the template</Link>}
      </div>
      {error && <p className="lv-msg err" style={{ width: "100%", margin: 0 }}>{error}</p>}
    </div>
  );
}

/** On a client's overview: food targets from a template, saved as a draft, waiting for Rhys to publish. */
export function TargetDraft({ clientId, name, draft }: { clientId: string; name: string; draft: { targets: TargetBody; source: SourceRef | null } | null }) {
  const router = useRouter();
  const { emit } = useFeedback();
  const toast = useToast();
  const [pending, start] = useSafeTransition();
  return (
    <>
      {draft && (
        <div className="lv-card" style={{ maxWidth: 640, background: "var(--bg-2)" }} role="region" aria-label="Draft targets">
          <p style={{ marginTop: 0 }}><b>Draft</b>{draft.source ? ` ${sourceWords(draft.source).replace(/^From/, "from")}` : ""}. {name} can&apos;t see it until you publish.</p>
          <TargetGrid t={draft.targets} label="Draft targets" />
          <div className="lv-acts" style={{ marginTop: 12 }}>
            <button className="btn btn-accent btn-sm" disabled={pending} onClick={() => start(async () => {
              const r = await publishTargetDraftAction(clientId);
              if (!r.ok) { emit("warning"); return; }
              emit("success"); toast({ title: "Targets published", body: `${name} sees them next time they open the app.` }); router.refresh();
            })}>Publish these</button>
            <button className="btn btn-ghost btn-sm" disabled={pending} onClick={() => start(async () => {
              await discardTargetDraftAction(clientId);
              emit("confirm"); toast({ title: "Draft thrown away", body: "Their targets stay as they are." }); router.refresh();
            })}>Throw away draft</button>
          </div>
        </div>
      )}
    </>
  );
}
