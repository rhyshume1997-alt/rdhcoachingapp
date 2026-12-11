"use client";

import { useSafeTransition } from "@/components/feedback/useSafeTransition";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { previewClientCsv, toImport, type ClientImportPreview } from "@/domain/coaching/client-import";
import { importClientsAction } from "@/server/actions/coach";
import { fmtDate } from "@/lib/dates";

const kg = (n: number | null) => (n == null ? null : `${n} kg`);
const day = (d: string | null) => (d ? fmtDate(d, "year") : null);

/**
 * Bring clients across from another app as a spreadsheet. Rhys sees every row first, picks a
 * tier for each package, and unticks anyone he doesn't want. Nobody's emailed.
 */
export function ClientImport({ tiers, emails, today }: { tiers: { id: string; name: string }[]; emails: string[]; today: string }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [pending, start] = useSafeTransition();
  const [preview, setPreview] = useState<ClientImportPreview | null>(null);
  const [tierFor, setTierFor] = useState<Record<string, string | null>>({});
  const [off, setOff] = useState<Set<number>>(new Set());
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});

  async function read(file: File | undefined) {
    if (!file) return;
    setMsg({});
    if (file.size > 2 * 1024 * 1024) { setMsg({ error: "That file's too big for a client list. Save it as CSV and try again." }); return; }
    const p = previewClientCsv(await file.text(), emails, today);
    const guess: Record<string, string | null> = {};
    for (const pkg of p.packages) guess[pkg] = tiers.find((t) => t.name.trim().toLowerCase() === pkg.trim().toLowerCase())?.id ?? null;
    setTierFor(guess);
    setOff(new Set());
    setPreview(p);
  }

  const adds = preview?.rows.filter((r) => r.action === "add") ?? [];
  const chosen = adds.filter((r) => !off.has(r.line));
  const left = preview?.rows.filter((r) => r.action !== "add" && r.problems.length) ?? [];
  const toggle = (line: number) => setOff((s) => { const n = new Set(s); if (n.has(line)) n.delete(line); else n.add(line); return n; });

  return (
    <div>
      <div className="lv-acts">
        <button className="btn btn-line" onClick={() => input.current?.click()}>Choose a CSV</button>
        <input ref={input} type="file" accept=".csv,.tsv,.txt,text/csv,text/plain" hidden
          onChange={(e) => { void read(e.target.files?.[0]); e.target.value = ""; }} />
      </div>
      <p className="t-xs muted" style={{ margin: "8px 0 0" }}>
        Moving from another app? Import a CSV with First name, Last name, Email, Package, Client since, Date of birth, Start kg and Current kg.
        You&apos;ll see everyone before anything&apos;s saved. Nobody gets an email until you send their invite.
      </p>
      {msg.ok && <p className="lv-msg ok">{msg.ok}</p>}
      {msg.error && <p className="lv-msg err">{msg.error}</p>}

      {preview && (
        <div className="lv-card" aria-label="Clients to bring across" style={{ marginTop: 12 }}>
          <div className="label">From your spreadsheet</div>
          {preview.problem ? <p className="lv-msg err">{preview.problem}</p> : (
            <>
              <p style={{ margin: "8px 0" }}><b>{chosen.length}</b> to add{adds.length !== chosen.length ? <> · {adds.length - chosen.length} unticked</> : null}{left.length ? <> · <b>{left.length}</b> left out</> : null}</p>
              {preview.ignoredColumns.length > 0 && <p className="t-xs muted">Not brought across: {preview.ignoredColumns.join(", ")}.</p>}

              {preview.packages.length > 0 && (
                <>
                  <div className="label" style={{ marginTop: 12 }}>Which tier is each package?</div>
                  <div className="lv-fields">
                    {preview.packages.map((pkg) => (
                      <label key={pkg}>{pkg || "No package"}
                        <select aria-label={`Tier for ${pkg || "no package"}`} value={tierFor[pkg] ?? ""} onChange={(e) => setTierFor((t) => ({ ...t, [pkg]: e.target.value || null }))}>
                          <option value="">No tier yet</option>
                          {tiers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                        </select>
                      </label>
                    ))}
                  </div>
                </>
              )}

              {adds.length > 0 && (
                <>
                  <div className="label" style={{ marginTop: 12 }}>Untick anyone you don&apos;t want to bring</div>
                  {adds.map((r) => (
                    <label key={r.line} className="lv-row" style={{ cursor: "pointer" }}>
                      <div>
                        <div className="t">{r.name} <span className="t-xs dim">{r.email}</span></div>
                        <div className="s">{[r.pkg || "No package", r.startedOn ? `since ${day(r.startedOn)}` : null, r.startKg != null ? `started ${kg(r.startKg)}` : null, r.currentKg != null ? `now ${kg(r.currentKg)}` : null].filter(Boolean).join(" · ")}</div>
                        {r.warnings.length > 0 && <div className="s" style={{ color: "var(--warm)" }}>{r.warnings.join(" ")}</div>}
                      </div>
                      <input type="checkbox" aria-label={`Bring ${r.name}`} checked={!off.has(r.line)} onChange={() => toggle(r.line)} />
                    </label>
                  ))}
                </>
              )}

              {left.length > 0 && (
                <>
                  <div className="label" style={{ marginTop: 12 }}>Left out</div>
                  {left.map((r) => <div key={r.line} className="lv-row"><div><div className="t">Line {r.line}{r.name ? `: ${r.name}` : ""}</div><div className="s">{r.problems.join(" ")}</div></div></div>)}
                </>
              )}
            </>
          )}
          <div className="lv-acts" style={{ marginTop: 12 }}>
            {!preview.problem && chosen.length > 0 && (
              <button className="btn btn-accent" disabled={pending} onClick={() => start(async () => {
                const r = await importClientsAction(toImport(chosen, tierFor));
                if (r.ok) {
                  setPreview(null);
                  setMsg({ ok: `Done. ${r.added} client${r.added === 1 ? "" : "s"} added${r.weights ? `, with ${r.weights} weigh-in${r.weights === 1 ? "" : "s"}` : ""}. Send each one their invite when you're ready.` });
                  router.refresh();
                } else setMsg({ error: r.error });
              })}>{pending ? "Adding…" : `Add ${chosen.length} client${chosen.length === 1 ? "" : "s"}`}</button>
            )}
            <button className="btn btn-ghost" onClick={() => setPreview(null)}>{chosen.length ? "Cancel" : "Close"}</button>
          </div>
        </div>
      )}
    </div>
  );
}
