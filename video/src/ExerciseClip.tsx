import { AbsoluteFill, interpolate, useCurrentFrame } from "remotion";
import { MOVE_OF_PATTERN, poseFor, type Pt } from "./figure";

export type ExerciseClipProps = {
  name: string;
  pattern: string;
  equipment: string;
  muscles: string;
  cues: string[];
};

// the app's light theme: warm neutrals, one soft blue
const BG = "#F4F0E8", INK = "#1F1B16", MUTED = "#6B645A", LINE = "#CFC8BB", ACCENT = "#3A64AE";
const FONT_HEAD = "'Bebas Neue', 'Oswald', 'Arial Narrow', Impact, sans-serif";
const FONT_BODY = "'Supreme', 'Inter', 'Helvetica Neue', Arial, sans-serif";

const line = (a: Pt, b: Pt) => `M${a.x.toFixed(1)} ${a.y.toFixed(1)}L${b.x.toFixed(1)} ${b.y.toFixed(1)}`;

/** 4 seconds at 30fps: two slow reps, the first frame is the start position so it loops cleanly */
export const CLIP_FRAMES = 120;

export const ExerciseClip: React.FC<ExerciseClipProps> = ({ name, pattern, equipment, muscles, cues }) => {
  const frame = useCurrentFrame();
  const m = MOVE_OF_PATTERN[pattern] ?? MOVE_OF_PATTERN.legs!;
  const p = 0.5 - 0.5 * Math.cos((2 * Math.PI * frame) / 60);
  const pose = poseFor(m.move, p);
  const fade = interpolate(frame, [0, 8], [0, 1], { extrapolateRight: "clamp" });
  const stroke = { stroke: INK, strokeWidth: 9, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, fill: "none" };
  const shown = cues.filter(Boolean).slice(0, 2);
  const title = name.length > 22 ? 78 : 96;

  return (
    <AbsoluteFill style={{ background: BG, color: INK, fontFamily: FONT_BODY, opacity: fade }}>
      <div style={{ position: "absolute", left: 60, right: 60, top: 80 }}>
        <div style={{ fontSize: 28, letterSpacing: "0.14em", textTransform: "uppercase", color: ACCENT, fontWeight: 700 }}>{m.label}</div>
        <div style={{ fontFamily: FONT_HEAD, fontSize: title, lineHeight: 1.0, marginTop: 14, textTransform: "uppercase" }}>{name}</div>
      </div>

      <svg viewBox="0 -70 400 470" width={600} height={705} style={{ position: "absolute", left: 60, top: 290 }}>
        <path d="M20 360H380" stroke={LINE} strokeWidth={3} />
        <g {...stroke}>
          <path d={line(pose.ankle, pose.knee)} />
          <path d={line(pose.knee, pose.hip)} />
          <path d={line(pose.hip, pose.shoulder)} />
          <path d={line(pose.shoulder, pose.elbow)} />
          <path d={line(pose.elbow, pose.wrist)} />
          <path d={`M${pose.ankle.x} ${pose.ankle.y}h22`} />
        </g>
        <circle cx={pose.head.x} cy={pose.head.y} r={21} fill={BG} stroke={INK} strokeWidth={9} />
        {pose.load && <circle cx={pose.load.x} cy={pose.load.y} r={17} fill={ACCENT} />}
      </svg>

      <div style={{ position: "absolute", left: 60, right: 60, bottom: 90 }}>
        <div style={{ fontSize: 30, color: MUTED, fontWeight: 600 }}>{[equipment, muscles].filter(Boolean).join("  ·  ")}</div>
        <div style={{ height: 2, background: LINE, margin: "22px 0" }} />
        {shown.map((c) => (
          <div key={c} style={{ fontSize: 40, lineHeight: 1.25, fontWeight: 600, marginBottom: 12 }}>{c}</div>
        ))}
      </div>
    </AbsoluteFill>
  );
};
