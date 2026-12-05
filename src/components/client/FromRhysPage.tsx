"use client";

import Link from "next/link";

import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { MORE } from "./MorePage";
import "./extras.css";
import { ClientShell, ProtoBar } from "./ClientShell";
import { I } from "./icons";
import "./from-rhys.css";
import { Wordmark } from "@/components/brand/Wordmark";
import { ThemeToggle } from "@/components/theme/ThemeToggle";
import { Pressable } from "@/components/motion/primitives";
import { spring } from "@/lib/motion/tokens";
import { fmtBytes, forClient, type CoachFile } from "@/domain/coaching/broadcasts";
import { DEMO_CLIENT_ID, useCoachSetup } from "@/prototype/setup-store";
import { demoPdfSize, openPdf, useFromRhys, useReadIds } from "@/prototype/from-rhys-store";

export const fmtDay = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

/** Everything Rhys has sent this client: announcements, wins and files. */
export function FromRhysPage({ open: initialOpen }: { open?: string }) {
  const [data, , hydrated] = useFromRhys();
  const [setup] = useCoachSetup();
  const [readIds, setRead] = useReadIds();
  const [open, setOpen] = useState<string | null>(initialOpen ?? null);
  const mine = forClient(data, DEMO_CLIENT_ID, setup.clientTier[DEMO_CLIENT_ID]);
  const read = new Set(readIds);

  // opening an announcement (or arriving from the Today card) counts as reading it; seeing a win does too
  useEffect(() => {
    if (!hydrated) return;
    const seen = [...mine.wins.map((w) => w.id), ...(open ? [open] : [])].filter((id) => !read.has(id));
    if (seen.length) setRead((r) => [...new Set([...r, ...seen])]);
  }, [hydrated, open, mine.wins.length]);

  const fileById = (id?: string) => (id ? data.files.find((f) => f.id === id) : undefined);

  return (
    <ClientShell active="coach">
      <ProtoBar items={[{ href: "/client", label: "← Today" }, { href: "/client/progress", label: "Progress" }, { href: "/coach/updates", label: "Rhys sends one →" }]} />
      <header className="app-top">
        <Wordmark height={20} />
        <div className="right"><ThemeToggle compact /></div>
      </header>

      <section className="section fr-head">
        <div className="label accent">Your coach</div>
        <h1 className="d-xl" style={{ margin: "8px 0 0" }}>From Rhys</h1>
      </section>
      <section className="section" aria-label="With Rhys" style={{ paddingBottom: 18 }}>
        <div className="mo-grid">
          {MORE.filter((m) => m.group === "coaching").map((m) => (
            <Link key={m.href} href={m.href} className="mo-tile"><b>{m.title}</b><span>{m.sub}</span></Link>
          ))}
        </div>
        <Link href="/client/more" className="xx-link" style={{ display: "inline-flex", alignItems: "center", marginTop: 6 }}>Everything else</Link>
      </section>

      {!hydrated ? <div style={{ minHeight: 400 }} /> : (
        <>
          <section className="section" aria-label="Announcements">
            <div className="sec-head"><span className="label">Announcements</span></div>
            {mine.announcements.length === 0 && <p className="fr-empty">Nothing yet. When Rhys sends something out it lands here.</p>}
            <ul className="fr-anns">
              {mine.announcements.map((a) => {
                const isOpen = open === a.id;
                const unread = !read.has(a.id);
                const file = fileById(a.fileId);
                return (
                  <li key={a.id} className={`fr-ann ${isOpen ? "open" : ""}`} id={a.id}>
                    <Pressable className="fr-ann-head" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : a.id)}>
                      <span className="fr-dot" data-on={unread || undefined} aria-label={unread ? "New" : undefined} />
                      <span className="fr-ann-t">
                        <span className="rt">{a.title}</span>
                        <span className="rs">{fmtDay(a.sentAt)}{a.pinned ? " · pinned" : ""}{file ? " · PDF attached" : ""}</span>
                      </span>
                      <span className="fr-chev" aria-hidden><I.chevron /></span>
                    </Pressable>
                    <AnimatePresence initial={false}>
                      {isOpen && (
                        <motion.div className="fr-ann-body" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={spring.snap}>
                          <div className="fr-paper">
                            {a.body.split(/\n{2,}/).map((p, i) => <p key={i}>{p}</p>)}
                            <div className="fr-sign">Rhys</div>
                          </div>
                          {file && <FileRow f={file} />}
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </li>
                );
              })}
            </ul>
          </section>

          <div className="sec-gap" />
          <section className="section" aria-label="Wins from Rhys">
            <div className="sec-head"><span className="label">Things Rhys noticed</span></div>
            {mine.wins.length === 0 ? (
              <p className="fr-empty">When you hit something worth shouting about, Rhys will tell you here.</p>
            ) : (
              <div className="fr-wins">
                {mine.wins.map((w) => (
                  <div key={w.id} className="paper-note">
                    <span className="pr" />
                    <div>
                      <div className="pl">Rhys · {fmtDay(w.sentAt)}</div>
                      <p style={{ marginBottom: 0 }}>{w.text}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <div className="sec-gap" />
          <section className="section" aria-label="Files">
            <div className="sec-head"><span className="label">Files</span><span className="t-xs dim">{mine.files.length} PDF{mine.files.length === 1 ? "" : "s"}</span></div>
            {mine.files.length === 0 ? <p className="fr-empty">No files yet.</p> : (
              <div className="fr-files">{mine.files.map((f) => <FileRow key={f.id} f={f} />)}</div>
            )}
          </section>
        </>
      )}
      <div style={{ height: 32 }} />
    </ClientShell>
  );
}

function FileRow({ f }: { f: CoachFile }) {
  const [failed, setFailed] = useState(false);
  const size = f.sizeBytes || demoPdfSize(f.id);
  const go = () => {
    // open the tab inside the tap, or Safari blocks it; then point it at the PDF
    const w = window.open("", "_blank");
    if (w) w.opener = null;
    void openPdf(f.id, w).then((ok) => setFailed(!ok));
  };
  return (
    <div className="fr-file">
      <span className="fr-pdf" aria-hidden>PDF</span>
      <span>
        <span className="rt">{f.title}</span>
        <span className="rs">{[f.note, fmtBytes(size)].filter(Boolean).join(" · ")}</span>
        {failed && <span className="rs" style={{ color: "var(--attention)" }}>Couldn&apos;t open that one. Ask Rhys to send it again.</span>}
      </span>
      <Pressable className="btn btn-line fr-open" onClick={go} aria-label={`Open ${f.title}`}>Open</Pressable>
    </div>
  );
}
