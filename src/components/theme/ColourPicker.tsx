"use client";

import { useEffect, useRef, useState } from "react";
import { colours, paletteName, templates } from "@/lib/palettes";
import { isPalette, ACCENT_DEFS, ACCENTS, DEFAULT_ACCENT, type Accent, type Pref, type ThemeChoice } from "@/lib/accents";
import { applyAccent, applyTheme, currentAccent, storeAccent, THEME_KEY } from "@/lib/theme";
import { submit as tok } from "@/lib/motion/tokens";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { SubmitButton, useSubmitState } from "@/components/feedback/Submit";
import { usePrefSaver } from "./PrefSaver";
import "./colour.css";

const THEMES: { id: ThemeChoice; label: string }[] = [
  { id: "light", label: "Light" },
  { id: "dark", label: "Dark" },
  { id: "system", label: "Match my phone" },
];

const localTheme = (): ThemeChoice => {
  try { const t = localStorage.getItem(THEME_KEY); return t === "light" || t === "dark" ? t : "system"; } catch { return "system"; }
};

/**
 * Pick a colour and light or dark. Tapping a swatch or a theme changes the whole page straight
 * away, as the preview; nothing's kept until "Use this" / "Save". Leaving without saving (or
 * "Skip for now") puts back what was there.
 *
 * Live: saved to user_pref through the layout's PrefSaver, so it follows the person to another
 * device. Demo: this phone only.
 *
 * - first: the one-time screen after joining (or Rhys's setup): "Use this" and "Skip for now"
 * - settings: Account (clients) or Settings (Rhys): "Save"
 */
export function ColourPicker({ mode, initial, onDone, where = "Account" }: {
  mode: "first" | "settings";
  /** the stored choice (live); the demo reads this phone's */
  initial?: Pref | null;
  /** first run: after Use this or Skip (e.g. refresh the welcome screen, or go to Today) */
  onDone?: () => void;
  /** where they can change it later, for the first-run line */
  where?: string;
}) {
  const save = usePrefSaver();
  const { emit } = useFeedback();
  const [kept, setKept] = useState<Pref | null>(initial ?? null);
  const [accent, setAccent] = useState<Accent>(initial?.accent ?? DEFAULT_ACCENT);
  const [theme, setTheme] = useState<ThemeChoice>(initial?.theme ?? "system");
  const [err, setErr] = useState<string | null>(null);
  const use = useSubmitState();
  const skip = useSubmitState();
  const keptRef = useRef<Pref | null>(kept);
  keptRef.current = kept;

  // the demo (and a live person with no row yet) start from what this phone shows
  useEffect(() => {
    if (initial) return;
    const p = { accent: currentAccent(), theme: localTheme() };
    setAccent(p.accent); setTheme(p.theme); setKept(p);
  }, [initial]);

  // leaving without saving puts the kept colour and theme back
  useEffect(() => () => {
    const k = keptRef.current;
    if (!k) return;
    applyAccent(k.accent);
    applyTheme(k.theme);
  }, []);

  const pickAccent = (a: Accent) => { emit("selection"); setAccent(a); setErr(null); applyAccent(a); };
  const pickTheme = (t: ThemeChoice) => { emit("selection"); setTheme(t); setErr(null); applyTheme(t); };

  const keep = async (p: Pref) => {
    const r = save ? await save(p) : ({ ok: true } as const);
    if (!r.ok) { setErr(r.error); return r; }
    storeAccent(p.accent);
    try { localStorage.setItem(THEME_KEY, p.theme); } catch { /* private mode */ }
    applyAccent(p.accent); applyTheme(p.theme);
    setKept(p);
    return r;
  };

  const onUse = async () => {
    const r = await use.run(() => keep({ accent, theme }));
    if (r?.ok && onDone) window.setTimeout(onDone, tok.seeMs);
  };
  const onSkip = async () => {
    // Skipping discards the preview and keeps any previously saved choice.
    const p = kept ?? { accent: DEFAULT_ACCENT, theme: localTheme() };
    setAccent(p.accent); setTheme(p.theme); applyAccent(p.accent); applyTheme(p.theme);
    const r = await skip.run(() => keep(p));
    if (r?.ok && onDone) window.setTimeout(onDone, tok.seeMs);
  };

  const selected = colours(accent);
  const changeColour = (index: number, hex: string) => {
    const copy = [...selected];
    copy[index] = hex;
    const next = "p-" + copy.map(c => c.slice(1).toUpperCase()).join("-");
    if (isPalette(next)) { setAccent(next); applyAccent(next); setErr(null); }
  };
  const changed = !kept || kept.accent !== accent || kept.theme !== theme;

  return (
    <div className="pk">
      <label className="pk-label" htmlFor="palette-select">Colour template</label>
      <select id="palette-select" className="palette-select" value={accent} onChange={e => pickAccent(e.target.value as Accent)}>
        {!isPalette(accent) && <option value={accent}>{paletteName(accent)}</option>}
        {isPalette(accent) && !templates.some(([, id]) => id === accent) && <option value={accent}>Custom colours</option>}
        {templates.map(([name,id]) => <option key={id} value={id}>{name}</option>)}
      </select>
      {mode === "settings" && accent !== DEFAULT_ACCENT && (
        <button type="button" className="btn btn-line" onClick={() => pickAccent(DEFAULT_ACCENT)}>
          Try Royal Purple &amp; Platinum
        </button>
      )}
      <div className="palette-fields">
        {["Primary", "Secondary", "Buttons"].map((label, index) => (
          <label key={label}>{label}
            <input type="color" aria-label={label + " colour"} value={selected[index]} onChange={e => changeColour(index, e.target.value)} />
            <span>{selected[index]}</span>
          </label>
        ))}
      </div>
      <p className="t-xs muted pk-note">Pick any colour to customise it. Backgrounds and text adjust for readability.</p>
      <div className="pk-label" id="pk-colour">Classic accents</div>
      <div className="pk-sw" role="radiogroup" aria-labelledby="pk-colour">
        {ACCENTS.map((a) => (
          <button key={a} type="button" role="radio" aria-checked={accent === a} className="pk-swatch accent-scope" data-accent={a} onClick={() => pickAccent(a)}>
            <span className="pk-dot" aria-hidden />
            <span className="pk-name">{ACCENT_DEFS[a].label}{a === "blue" && <>{" "}<span className="pk-def">The RDH blue</span></>}</span>
          </button>
        ))}
      </div>

      <div className="pk-label" id="pk-theme">Light or dark</div>
      <div className="seg pk-seg" role="radiogroup" aria-labelledby="pk-theme">
        {THEMES.map((t) => (
          <button key={t.id} type="button" role="radio" aria-checked={theme === t.id} onClick={() => pickTheme(t.id)}>{t.label}</button>
        ))}
      </div>

      {/* what it looks like: a card and a button in the colour, on this page's own surfaces */}
      <div className="pk-prev" aria-label={`Preview in ${paletteName(accent)}`} role="img">
        <div className="pk-prev-rule" />
        <div>
          <div className="pk-prev-eye">Today</div>
          <div className="pk-prev-t">Upper A</div>
          <div className="pk-prev-bar"><i /></div>
          <div className="pk-prev-row">
            <span className="btn btn-accent pk-prev-btn">Start workout</span>
            <span className="chip accent">PR</span>
          </div>
        </div>
      </div>
      <p className="t-xs dim pk-note">Pictures you share always use the RDH blue.</p>

      {err && <p className="lv-err" role="alert">{err}</p>}
      {mode === "first" ? (
        <div className="pk-acts">
          <SubmitButton type="button" phase={use.phase} className="btn btn-accent btn-lg btn-block" busyLabel="Saving…" doneLabel="Done" onClick={onUse} disabled={skip.busy}>Use this</SubmitButton>
          <SubmitButton type="button" phase={skip.phase} className="btn btn-line btn-lg btn-block" busyLabel="Saving…" doneLabel="Done" onClick={onSkip} disabled={use.busy} haptic="selection" data-back="">Skip for now</SubmitButton>
          <p className="t-xs dim">You can change it any time in {where}.</p>
        </div>
      ) : (
        <div className="pk-acts pk-acts-row">
          {changed && kept && <button type="button" className="btn btn-line" disabled={use.busy} onClick={() => { pickAccent(kept.accent); pickTheme(kept.theme); }}>Cancel</button>}
          <SubmitButton type="button" phase={use.phase} className="btn btn-accent" busyLabel="Saving…" doneLabel="Saved" onClick={onUse} disabled={!changed && use.phase === "idle"}>Save</SubmitButton>
        </div>
      )}
    </div>
  );
}
