import { Easing, interpolate, useCurrentFrame } from "remotion";

/**
 * The RDH mascot: an original little lifter in flat brand shapes. No outlines, no gradients.
 * Colours are the app's light-theme tokens, picked to read on both the oat and the dark background.
 */
export const COLORS = {
  shirt: "#6A93D5", // --accent
  shorts: "#3A62A6", // --accent-ink
  skin: "#E3A57E", // --warm (apricot)
  band: "#3A62A6",
  shoe: "#8A8176", // a warm mid grey that shows on oat and on near-black
  face: "#25221E", // --ink, only on the apricot face
  bar: "#9A9086",
  plate: "#3A62A6",
  badge: "#6A93D5",
  badgeIn: "#F6F1E9", // --bg (oat)
  shadow: "rgba(37,34,30,.16)",
} as const;

export const FPS = 20;
export const FRAMES = 30;
export const SIZE = 224;

/** A pose: everything the figure needs for one frame. Angles are degrees from hanging straight down, outward positive. */
export interface Pose {
  /** whole figure lifted (negative) or dipped (positive), in viewBox units */
  y: number;
  /** squat depth: hips drop and knees push out */
  crouch: number;
  lArm: [number, number];
  rArm: [number, number];
  /** head tilt, degrees */
  nod: number;
  /** extras held in the hands */
  bar?: boolean;
  badge?: number; // badge scale 0..1, in the right hand
  thumb?: boolean;
  fist?: boolean;
  /** happy closed eyes */
  beam?: boolean;
}

const UP = 0; // hanging down
const ease = Easing.bezier(0.23, 1, 0.32, 1);
const inOut = Easing.bezier(0.77, 0, 0.175, 1);

/** interpolate one number across keyframes */
export function key(frame: number, at: number[], v: number[], e = inOut): number {
  return interpolate(frame, at, v, { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: e });
}

function limb(x: number, y: number, a1: number, a2: number, side: 1 | -1, l1 = 14, l2 = 14) {
  const r1 = (a1 * Math.PI) / 180;
  const r2 = ((a1 + a2) * Math.PI) / 180;
  const ex = x + side * Math.sin(r1) * l1;
  const ey = y + Math.cos(r1) * l1;
  const hx = ex + side * Math.sin(r2) * l2;
  const hy = ey + Math.cos(r2) * l2;
  return { ex, ey, hx, hy };
}

export const Figure: React.FC<{ pose: Pose }> = ({ pose }) => {
  const hipY = 70 + pose.crouch;
  const shY = 47 + pose.crouch;
  const headY = 32 + pose.crouch;
  const knee = pose.crouch * 0.9;
  const l = limb(40, shY, pose.lArm[0], pose.lArm[1], -1);
  const r = limb(60, shY, pose.rArm[0], pose.rArm[1], 1);
  return (
    <svg viewBox="0 0 100 100" width={SIZE} height={SIZE} style={{ overflow: "visible" }}>
      {/* ground shadow shrinks as the figure leaves the floor */}
      <ellipse cx={50} cy={94} rx={18 + pose.y * 0.25} ry={2.6} fill={COLORS.shadow} />
      <g transform={`translate(0 ${pose.y})`}>
        {/* legs */}
        <polyline points={`45,${hipY} ${44 - knee},${(hipY + 92) / 2} 44,92`} fill="none" stroke={COLORS.skin} strokeWidth={6.5} strokeLinecap="round" strokeLinejoin="round" />
        <polyline points={`55,${hipY} ${56 + knee},${(hipY + 92) / 2} 56,92`} fill="none" stroke={COLORS.skin} strokeWidth={6.5} strokeLinecap="round" strokeLinejoin="round" />
        <rect x={38} y={90.5} width={9} height={4.5} rx={2.2} fill={COLORS.shoe} />
        <rect x={53} y={90.5} width={9} height={4.5} rx={2.2} fill={COLORS.shoe} />
        {/* shorts and shirt */}
        <rect x={39} y={hipY - 6} width={22} height={11} rx={3} fill={COLORS.shorts} />
        <rect x={38} y={shY - 4} width={24} height={hipY - shY + 1} rx={6} fill={COLORS.shirt} />
        {/* arms */}
        <polyline points={`40,${shY} ${l.ex},${l.ey} ${l.hx},${l.hy}`} fill="none" stroke={COLORS.skin} strokeWidth={5.5} strokeLinecap="round" strokeLinejoin="round" />
        <polyline points={`60,${shY} ${r.ex},${r.ey} ${r.hx},${r.hy}`} fill="none" stroke={COLORS.skin} strokeWidth={5.5} strokeLinecap="round" strokeLinejoin="round" />
        <circle cx={l.hx} cy={l.hy} r={pose.fist ? 4 : 3.4} fill={COLORS.skin} />
        <circle cx={r.hx} cy={r.hy} r={pose.fist ? 4.4 : 3.4} fill={COLORS.skin} />
        {pose.thumb && <rect x={r.hx - 1.6} y={r.hy - 8.5} width={3.2} height={6.5} rx={1.6} fill={COLORS.skin} />}
        {/* sleeves */}
        <circle cx={40} cy={shY + 1} r={4.6} fill={COLORS.shirt} />
        <circle cx={60} cy={shY + 1} r={4.6} fill={COLORS.shirt} />
        {/* head */}
        <g transform={`rotate(${pose.nod} 50 ${headY + 9})`}>
          <circle cx={50} cy={headY} r={11} fill={COLORS.skin} />
          <rect x={39.4} y={headY - 7.5} width={21.2} height={4.2} rx={2.1} fill={COLORS.band} />
          {pose.beam ? (
            <>
              <path d={`M44.2 ${headY + 1.2} q1.8 -2.2 3.6 0`} stroke={COLORS.face} strokeWidth={1.3} fill="none" strokeLinecap="round" />
              <path d={`M52.2 ${headY + 1.2} q1.8 -2.2 3.6 0`} stroke={COLORS.face} strokeWidth={1.3} fill="none" strokeLinecap="round" />
            </>
          ) : (
            <>
              <circle cx={46} cy={headY + 0.6} r={1.25} fill={COLORS.face} />
              <circle cx={54} cy={headY + 0.6} r={1.25} fill={COLORS.face} />
            </>
          )}
          <path d={`M46.4 ${headY + 4.6} q3.6 3 7.2 0`} stroke={COLORS.face} strokeWidth={1.3} fill="none" strokeLinecap="round" />
        </g>
        {/* the barbell sits across both hands */}
        {pose.bar && (
          <g>
            <line x1={l.hx - 20} y1={(l.hy + r.hy) / 2} x2={r.hx + 20} y2={(l.hy + r.hy) / 2} stroke={COLORS.bar} strokeWidth={2.4} strokeLinecap="round" />
            <rect x={l.hx - 19} y={(l.hy + r.hy) / 2 - 7} width={5} height={14} rx={1.4} fill={COLORS.plate} />
            <rect x={r.hx + 14} y={(l.hy + r.hy) / 2 - 7} width={5} height={14} rx={1.4} fill={COLORS.plate} />
          </g>
        )}
        {/* a badge held up in the right hand */}
        {pose.badge != null && pose.badge > 0 && (
          <g transform={`translate(${r.hx} ${r.hy - 9}) scale(${pose.badge})`}>
            <circle r={8.5} fill={COLORS.badge} />
            <circle r={5.6} fill={COLORS.badgeIn} />
            <path d="M-2.8 0.2 l2 2 l3.8 -4.2" stroke={COLORS.shorts} strokeWidth={1.6} fill="none" strokeLinecap="round" strokeLinejoin="round" />
          </g>
        )}
      </g>
    </svg>
  );
};

/** The five clips: 1.5s each at 20fps, playing once and ending on a held pose. */
export const clips: Record<string, (f: number) => Pose> = {
  // a PR: wind up, a big fist-pump, a smaller second one, then hold
  fistPump: (f) => ({
    y: key(f, [0, 6, 10, 14, 30], [0, 2, -5, 0, 0], ease),
    crouch: key(f, [0, 6, 10, 30], [0, 3, 0, 0]),
    lArm: [key(f, [0, 30], [14, 14]), key(f, [0, 30], [10, 10])],
    rArm: [key(f, [0, 6, 11, 17, 21, 25, 30], [20, 40, 160, 135, 165, 150, 150], ease), key(f, [0, 6, 11, 30], [30, 70, 10, 10])],
    nod: key(f, [0, 10, 16, 30], [0, -6, -2, -3]),
    fist: true,
    beam: f > 10,
  }),
  // a level-up: dip, drive the bar overhead, lock it out
  overhead: (f) => {
    const press = key(f, [0, 6, 15, 30], [0, 0, 1, 1]);
    return {
      y: key(f, [0, 6, 12, 16, 30], [0, 0, -3, 0, 0], ease),
      crouch: key(f, [0, 5, 9, 14, 30], [0, 5, 5, 0, 0]),
      lArm: [interpolate(press, [0, 1], [70, 170]), interpolate(press, [0, 1], [110, 4])],
      rArm: [interpolate(press, [0, 1], [70, 170]), interpolate(press, [0, 1], [110, 4])],
      nod: key(f, [0, 15, 30], [0, -5, -5]),
      bar: true,
      beam: f > 15,
    };
  },
  // a badge: the right arm comes up holding it, it pops to size, a little hop
  badge: (f) => ({
    y: key(f, [0, 12, 16, 20, 30], [0, 0, -3, 0, 0], ease),
    crouch: key(f, [0, 10, 14, 30], [0, 2, 0, 0]),
    lArm: [key(f, [0, 30], [16, 16]), key(f, [0, 30], [8, 8])],
    rArm: [key(f, [0, 12, 30], [15, 160, 160], ease), key(f, [0, 12, 30], [10, 0, 0])],
    nod: key(f, [0, 14, 30], [0, -7, -4]),
    badge: key(f, [4, 12, 15, 18], [0, 1.1, 0.95, 1], ease),
    beam: f > 14,
  }),
  // a goal hit: crouch, jump with both arms up, land soft
  jump: (f) => ({
    y: key(f, [0, 5, 12, 19, 22, 30], [0, 0, -16, 0, 1, 0], inOut),
    crouch: key(f, [0, 5, 8, 18, 21, 25, 30], [0, 6, 0, 0, 4, 0, 0]),
    lArm: [key(f, [0, 5, 10, 20, 30], [20, 30, 150, 145, 140], ease), key(f, [0, 30], [8, 8])],
    rArm: [key(f, [0, 5, 10, 20, 30], [20, 30, 150, 145, 140], ease), key(f, [0, 30], [8, 8])],
    nod: key(f, [0, 10, 30], [0, -4, -2]),
    fist: true,
    beam: f > 9,
  }),
  // a check-in sent: a nod and a thumbs-up
  thumbsUp: (f) => ({
    y: 0,
    crouch: key(f, [0, 30], [0, 0]),
    lArm: [key(f, [0, 30], [12, 12]), key(f, [0, 30], [8, 8])],
    rArm: [key(f, [0, 10, 30], [15, 55, 55], ease), key(f, [0, 10, 30], [10, 95, 95], ease)],
    nod: key(f, [0, 12, 17, 22, 30], [0, 0, 7, -2, 0]),
    fist: true,
    thumb: f >= 8,
    beam: f > 14 && f < 24,
  }),
};

export const Clip: React.FC<{ clip: string }> = ({ clip }) => {
  const frame = useCurrentFrame();
  const pose = (clips[clip] ?? clips.thumbsUp!)(frame);
  return (
    <div style={{ width: SIZE, height: SIZE, display: "grid", placeItems: "center" }}>
      <Figure pose={pose} />
    </div>
  );
};

export const HANGING = UP;
