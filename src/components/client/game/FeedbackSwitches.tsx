"use client";

import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { useLiftFactsOn } from "@/lib/facts/pref";
import "./game.css";

/**
 * Sounds, buzzes and movement, per phone. Sound is off until the client turns it on. On iPhone the
 * web only gets a light tick when a switch is flipped, so we don't promise more than that there.
 */
export function FeedbackSwitches() {
  const { settings, update, capabilities: cap, emit } = useFeedback();
  const [factsOn, setFactsOn] = useLiftFactsOn();
  const buzz = cap.haptics === "none" ? "This phone or browser can't buzz, so this does nothing here." : cap.haptics === "ios-switch-tick" ? "On iPhone this is a light tick on some taps." : "A short buzz when you log a set, tick a habit or get a PR.";
  return (
    <ul className="gm-switches" aria-label="On this phone">
      <li>
        <label htmlFor="fb-sound"><b>Sounds</b><span className="s">{cap.sound ? "Short, quiet tones for PRs, closing your habit ring, badges and levels." : "This browser can't play them."}</span></label>
        <input id="fb-sound" type="checkbox" role="switch" checked={settings.sound} disabled={!cap.sound} onChange={(e) => { emit("selection"); update({ sound: e.target.checked }); }} />
      </li>
      <li>
        <label htmlFor="fb-buzz"><b>Buzz</b><span className="s">{buzz}</span></label>
        <input id="fb-buzz" type="checkbox" role="switch" checked={settings.haptics} onChange={(e) => { update({ haptics: e.target.checked }); }} />
      </li>
      <li>
        <label htmlFor="fb-motion"><b>Less movement</b><span className="s">Numbers and bars jump straight to where they end up, and the page goes plain. Your phone&apos;s own setting does this too.</span></label>
        <input id="fb-motion" type="checkbox" role="switch" checked={settings.reducedMotion} onChange={(e) => { emit("selection"); update({ reducedMotion: e.target.checked }); }} />
      </li>
      <li>
        <label htmlFor="fb-facts"><b>Did you know facts</b><span className="s">A short lifting fact while you rest and when you finish, each with a link to the study.</span></label>
        <input id="fb-facts" type="checkbox" role="switch" checked={factsOn} onChange={(e) => { emit("selection"); setFactsOn(e.target.checked); }} />
      </li>
    </ul>
  );
}
