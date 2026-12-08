"use client";

import { useEffect, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import "./extras.css";
import "./from-rhys.css";
import { ClientShell } from "./ClientShell";
import { I } from "./icons";
import { Wordmark } from "@/components/brand/Wordmark";
import { ThemeToggle } from "@/components/theme/ThemeToggle";
import { Pressable } from "@/components/motion/primitives";
import { spring } from "@/lib/motion/tokens";
import { fmtBytes, type Announcement, type CoachFile, type Win } from "@/domain/coaching/broadcasts";

export const fmtDay = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

/** Opens a PDF in the phone's own viewer. The window is opened inside the tap (Safari needs that). */
export type FileOpener = (f: CoachFile, w: Window | null) => Promise<boolean>;

export interface FromRhysViewProps {
  /** already filtered to what reaches this client (on the server in live mode) */
  announcements: Announcement[];
  files: CoachFile[];
  wins: Win[];
  read: string[];
  hydrated: boolean;
  /** opening an announcement, or seeing a win, counts as reading it */
  onSeen: (seen: { announcements: string[]; wins: string[] }) => void;
  openFile: FileOpener;
  sizeOf?: (f: CoachFile) => number;
  initialOpen?: string;
  live?: boolean;
  /** demo only: the prototype bar and links into the rest of the demo */
  protoBar?: ReactNode;
  extra?: ReactNode;
}

/** Everything Rhys has sent this client: announcements, wins and files. */
export function FromRhysView({ announcements, files, wins, read: readIds, hydrated, onSeen, openFile, sizeOf, initialOpen, live = false, protoBar, extra }: FromRhysViewProps) {
  const [open, setOpen] = useState<string | null>(initialOpen ?? null);
  const read = new Set(readIds);

  useEffect(() => {
    if (!hydrated) return;
    const ws = wins.map((w) => w.id).filter((id) => !read.has(id));
    const as = open && !read.has(open) && announcements.some((a) => a.id === open) ? [open] : [];
    if (ws.length || as.length) onSeen({ announcements: as, wins: ws });
  }, [hydrated, open, wins.length]);

  return (
    <ClientShell active={live ? "today" : "coach"} live={live}>
      {protoBar}
      <header className="app-top">
        <Wordmark height={20} />
        <div className="right"><ThemeToggle compact /></div>
      </header>

      <section className="section fr-head">
        <div className="label accent">Your coach</div>
        <h1 className="d-xl" style={{ margin: "8px 0 0" }}>From Rhys</h1>
      </section>
      {extra}

      {!hydrated ? <div style={{ minHeight: 400 }} /> : (
        <>
          <section className="section" aria-label="Announcements">
            <div className="sec-head"><span className="label">Announcements</span></div>
            {announcements.length === 0 && <p className="fr-empty">Nothing yet. When Rhys sends something out it lands here.</p>}
            <ul className="fr-anns">
              {announcements.map((a) => {
                const isOpen = open === a.id;
                const unread = !read.has(a.id);
                const file = a.fileId ? files.find((f) => f.id === a.fileId) : undefined;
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
                          {file && <FileRow f={file} open={openFile} sizeOf={sizeOf} />}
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
            {wins.length === 0 ? (
              <p className="fr-empty">When you hit something worth shouting about, Rhys will tell you here.</p>
            ) : (
              <div className="fr-wins">
                {wins.map((w) => (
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
            <div className="sec-head"><span className="label">Files</span><span className="t-xs dim">{files.length} PDF{files.length === 1 ? "" : "s"}</span></div>
            {files.length === 0 ? <p className="fr-empty">No files yet.</p> : (
              <div className="fr-files">{files.map((f) => <FileRow key={f.id} f={f} open={openFile} sizeOf={sizeOf} />)}</div>
            )}
          </section>
        </>
      )}
      <div style={{ height: 32 }} />
    </ClientShell>
  );
}

function FileRow({ f, open, sizeOf }: { f: CoachFile; open: FileOpener; sizeOf?: (f: CoachFile) => number }) {
  const [failed, setFailed] = useState(false);
  const size = f.sizeBytes || sizeOf?.(f) || 0;
  const go = () => {
    // open the tab inside the tap, or Safari blocks it; then point it at the PDF
    const w = window.open("", "_blank");
    if (w) w.opener = null;
    void open(f, w).then((ok) => setFailed(!ok));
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
