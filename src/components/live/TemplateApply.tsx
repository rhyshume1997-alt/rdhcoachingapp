"use client";

import { useConfirm } from "@/components/ui/Confirm";
import { useSafeTransition } from "@/components/feedback/useSafeTransition";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { useToast } from "@/components/feedback/Toast";
import { lineSignature, lineWords, summarise, type ApplyLine, type ApplyMode, type TemplateKind } from "@/domain/coaching/templates";
import { applyTemplateAction } from "@/server/actions/templates";
import "./templates.css";

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * Giving a template to clients. Rhys ticks who gets it (all, by tier, or only people with nothing
 * yet), reads exactly what happens to each of them, then saves drafts or publishes. Anyone whose
 * programme was changed by hand since it came from a template is flagged, and he has to say yes to
 * replacing those changes. The server re-checks every one of them and refuses if anything moved.
 */
export function TemplateApply({ kind, id, version, lines, tiers, preset, onDone }: {
  kind: TemplateKind; id: string; version: number; lines: ApplyLine[]; tiers: { id: string; name: string }[];
  /** "update": start with everyone on an older version (or changed since) ticked */
  preset?: "update" | null;
  onDone?: () => void;
}) {
  const router = useRouter();
  const { emit } = useFeedback();
  const toast = useToast();
  const what = kind === "programme" ? "programme" : "targets";
  const [picked, setPicked] = useState<Set<string>>(() => new Set(preset === "update" ? lines.filter((l) => l.onVersion != null && (l.kind === "update" || l.editedSince)).map((l) => l.clientId) : []));
  const [tier, setTier] = useState("");
  const [fresh, setFresh] = useState(false);
  const [mode, setMode] = useState<ApplyMode>("draft");
  const [okEdits, setOkEdits] = useState(false);
  const [pending, start] = useSafeTransition();
  const [error, setError] = useState<string | null>(null);

  const shown = useMemo(() => lines.filter((l) => (!tier || (tier === "none" ? !l.tierId : l.tierId === tier)) && (!fresh || l.kind === "new")), [lines, tier, fresh]);
  const chosen = lines.filter((l) => picked.has(l.clientId));
  const sum = summarise(chosen);
  const allShown = shown.length > 0 && shown.every((l) => picked.has(l.clientId));
  const toggle = (cid: string) => { setPicked((s) => { const n = new Set(s); if (n.has(cid)) n.delete(cid); else n.add(cid); return n; }); setError(null); };
  const toggleAll = () => { setPicked((s) => { const n = new Set(s); for (const l of shown) if (allShown) n.delete(l.clientId); else n.add(l.clientId); return n; }); setError(null); };
  const now = (l: ApplyLine) => l.kind === "new" ? (kind === "programme" ? "No programme yet" : "No targets yet")
    : l.onVersion != null ? `On v${l.onVersion}${l.editedSince ? ", changed since" : ""}` : l.current ?? "";
  const blocked = sum.gets === 0 || (sum.edited > 0 && !okEdits);

  const [askFirst, confirmNode] = useConfirm();
  // publishing to several clients changes what they see at once: check first. Drafts don't.
  const go = async () => {
    if (mode === "publish" && !(await askFirst({
      title: `Publish to ${plural(sum.gets, "client")}?`,
      body: kind === "programme" ? "They get it next time they open a workout." : "They see the new targets next time they open the app.",
      yes: `Publish to ${plural(sum.gets, "client")}`, no: "Not yet",
    }))) return;
    run();
  };
  const run = () => start(async () => {
    setError(null);
    const expect = Object.fromEntries(chosen.map((l) => [l.clientId, lineSignature(l)]));
    const r = await applyTemplateAction(kind, id, version, chosen.map((l) => l.clientId), mode, expect);
    if (!r.ok) { emit("warning"); setError(r.error); return; }
    emit(mode === "publish" ? "success" : "confirm");
    const n = r.published.length + r.drafted.length;
    toast(mode === "publish"
      ? { title: `Published to ${plural(n, "client")}`, body: kind === "programme" ? "They get it next time they open a workout." : "They see the new targets next time they open the app." }
      : { title: `${plural(n, "draft")} saved`, body: kind === "programme" ? "Check each one on their Programme tab, then publish." : "Check each one on their page, then publish." });
    setPicked(new Set());
    setOkEdits(false);
    onDone?.();
    router.refresh();
  });

  return (
    <div className="lv-card" aria-label="Apply to clients" role="region">
      {confirmNode}
      <div className="ap">
        <div>
          <div className="label">Who gets v{version}</div>
          <div className="ap-filters">
            <label className="lv-check">Tier
              <select aria-label="Tier" value={tier} onChange={(e) => setTier(e.target.value)}>
                <option value="">Every tier</option>
                {tiers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                <option value="none">No tier</option>
              </select>
            </label>
            <label className="lv-check"><input type="checkbox" checked={fresh} onChange={(e) => setFresh(e.target.checked)} />{kind === "programme" ? "No programme yet" : "No targets yet"}</label>
          </div>
          {lines.length === 0 ? <p className="sub">No clients yet.</p> : (
            <>
              <label className="ap-all"><input type="checkbox" checked={allShown} onChange={toggleAll} disabled={!shown.length} />Select all{shown.length !== lines.length ? ` ${shown.length} shown` : ""}</label>
              <div className="ap-list">
                {shown.length === 0 && <p className="t-xs dim" style={{ padding: "10px 6px" }}>Nobody matches.</p>}
                {shown.map((l) => (
                  <label key={l.clientId} className="ap-row">
                    <input type="checkbox" aria-label={`Pick ${l.name}`} checked={picked.has(l.clientId)} onChange={() => toggle(l.clientId)} />
                    <span><span className="nm">{l.name}</span> <span className="s">{l.tierName ?? "No tier"}</span></span>
                    <span className="s">{now(l)}</span>
                  </label>
                ))}
              </div>
            </>
          )}
        </div>

        <div className="ap-prev" aria-label="What happens" role="region">
          <div className="label">What happens</div>
          {chosen.length === 0 ? <p className="t-xs dim">Tick the clients who should get it. Nothing&apos;s saved until you press the button.</p> : (
            <>
              <p style={{ margin: "8px 0 0" }}>
                <b>{plural(sum.gets, "client")}</b> {sum.gets === 1 ? "gets" : "get"} it
                {sum.replacing > 0 && <>, {sum.replacing === sum.gets ? "all" : sum.replacing} replacing what they&apos;ve got</>}
                {sum.skipped > 0 && <>. {plural(sum.skipped, "is", "are")} already on v{version}</>}.
              </p>
              <ul>
                {chosen.map((l) => (
                  <li key={l.clientId}>
                    <b>{l.name}</b>
                    {l.editedSince && !l.skip && <span className="chip attention">Changed since</span>}
                    {l.hasDraft && !l.skip && <span className="chip">Draft replaced</span>}
                    <div className="w">{lineWords(l, version, mode, what)}{l.editedSince && !l.skip ? ` The changes you made for ${l.name} go.` : ""}{l.hasDraft && !l.skip ? " The draft you had for them is replaced." : ""}</div>
                  </li>
                ))}
              </ul>
              <div className="ap-mode" role="radiogroup" aria-label="How">
                <label>
                  <input type="radio" name={`mode-${id}`} checked={mode === "draft"} onChange={() => setMode("draft")} />
                  <b>Save as a draft for each</b>
                  <span className="s">Nothing changes for them yet. Check each one and publish it yourself.</span>
                </label>
                <label>
                  <input type="radio" name={`mode-${id}`} checked={mode === "publish"} onChange={() => setMode("publish")} />
                  <b>Publish to each now</b>
                  <span className="s">{kind === "programme" ? "They get it next time they open a workout, with the usual note that their plan's changed." : "They see it next time they open the app."} Their old version stays in their history.</span>
                </label>
              </div>
              {sum.edited > 0 && (
                <label className="lv-check" style={{ marginBottom: 12 }}>
                  <input type="checkbox" checked={okEdits} onChange={(e) => setOkEdits(e.target.checked)} />
                  Replace the changes I made for {plural(sum.edited, "client")}
                </label>
              )}
              <div className="lv-acts">
                <button className="btn btn-accent" disabled={pending || blocked} onClick={() => void go()}>
                  {pending ? "Saving…" : mode === "publish" ? `Publish to ${plural(sum.gets, "client")}` : `Save ${plural(sum.gets, "draft")}`}
                </button>
              </div>
            </>
          )}
          {error && <p className="lv-msg err">{error}</p>}
        </div>
      </div>
    </div>
  );
}
