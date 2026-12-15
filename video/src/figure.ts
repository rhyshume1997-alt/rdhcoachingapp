/**
 * A side-on stick figure, drawn from a few joint targets. Everything is in a 400x400 box, facing right,
 * ground at y = 360. `p` runs 0 (start position) to 1 (the other end of the rep).
 */
export type Pt = { x: number; y: number };
export type Move = "squat" | "hinge" | "press" | "row" | "raise" | "curl" | "crunch";
export interface Pose {
  ankle: Pt; knee: Pt; hip: Pt; shoulder: Pt; head: Pt; elbow: Pt; wrist: Pt;
  /** where the load sits (bar end or dumbbell) */
  load: Pt | null;
}

const GROUND = 360;
const THIGH = 90, SHIN = 90, TORSO = 118, UPPER = 64, FORE = 60;
const lerp = (a: number, b: number, p: number) => a + (b - a) * p;
const pt = (x: number, y: number): Pt => ({ x, y });
const add = (a: Pt, b: Pt): Pt => pt(a.x + b.x, a.y + b.y);

/** the middle joint of a two-bone limb from `a` to `c`; `bend` is 1 or -1, the side it bends toward */
function joint(a: Pt, c: Pt, l1: number, l2: number, bend: 1 | -1): Pt {
  const dx = c.x - a.x, dy = c.y - a.y;
  const d = Math.min(Math.hypot(dx, dy), l1 + l2 - 0.5) || 0.001;
  const along = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, l1 * l1 - along * along));
  const ux = dx / d, uy = dy / d;
  return pt(a.x + ux * along + bend * uy * h, a.y + uy * along - bend * ux * h);
}

const towards = (from: Pt, angle: number, len: number): Pt => pt(from.x + Math.sin(angle) * len, from.y - Math.cos(angle) * len);

export function poseFor(move: Move, p: number): Pose {
  const ankle = pt(205, GROUND);
  let hip = pt(205, GROUND - (THIGH + SHIN) + 6);
  let lean = 0.06;
  let wristFrom: (s: Pt) => Pt;
  let load: "wrist" | "shoulder" | null = "wrist";
  let armBend: 1 | -1 = 1;
  let legBend: 1 | -1 = 1;
  let ank = ankle;

  switch (move) {
    case "squat": {
      hip = pt(lerp(205, 150, p), lerp(GROUND - 174, GROUND - 78, p));
      lean = lerp(0.06, 0.78, p);
      load = "shoulder";
      wristFrom = (s) => add(s, pt(9, -4));
      armBend = 1;
      break;
    }
    case "hinge": {
      hip = pt(lerp(205, 172, p), lerp(GROUND - 174, GROUND - 160, p));
      lean = lerp(0.06, 1.2, p);
      wristFrom = (s) => add(s, pt(0, UPPER + FORE - 2));
      break;
    }
    case "press": {
      lean = lerp(-0.02, -0.08, p);
      wristFrom = (s) => add(s, pt(lerp(16, 6, p), lerp(-6, -(UPPER + FORE - 6), p)));
      armBend = -1;
      break;
    }
    case "row": {
      hip = pt(172, GROUND - 156);
      lean = 1.0;
      wristFrom = (s) => add(s, pt(lerp(18, -46, p), lerp(UPPER + FORE - 8, 52, p)));
      armBend = -1;
      break;
    }
    case "raise": {
      wristFrom = (s) => towards(s, lerp(0.05, 1.5, p), UPPER + FORE);
      break;
    }
    case "curl": {
      wristFrom = (s) => {
        const e = add(s, pt(6, UPPER));
        const a = lerp(0.05, 2.55, p);
        return pt(e.x + Math.sin(a) * FORE, e.y + Math.cos(a) * FORE);
      };
      break;
    }
    case "crunch": {
      // lying on the back, knees up, curling the shoulders off the floor
      hip = pt(190, GROUND - 10);
      ank = pt(190 + 118, GROUND);
      const psi = lerp(0.02, 0.62, p);
      const knee = joint(hip, ank, THIGH, SHIN, 1);
      const shoulder = pt(hip.x - Math.cos(psi) * TORSO, hip.y - Math.sin(psi) * TORSO);
      const head = pt(shoulder.x - Math.cos(psi + 0.18) * 38, shoulder.y - Math.sin(psi + 0.18) * 38);
      const wrist = pt(head.x + 16, head.y + 14);
      const elbow = joint(shoulder, wrist, UPPER, FORE, -1);
      return { ankle: ank, knee, hip, shoulder, head, elbow, wrist, load: null };
    }
  }

  const knee = joint(hip, ank, THIGH, SHIN, legBend);
  const shoulder = towards(hip, lean, TORSO);
  const head = towards(shoulder, lean + 0.08, 36);
  const wrist = wristFrom(shoulder);
  const elbow = joint(shoulder, wrist, UPPER, FORE, armBend);
  const loadAt = load === "wrist" ? wrist : load === "shoulder" ? add(shoulder, pt(4, -4)) : null;
  return { ankle: ank, knee, hip, shoulder, head, elbow, wrist, load: loadAt };
}

/** the library's pattern field to the move drawn for it */
export const MOVE_OF_PATTERN: Record<string, { move: Move; label: string }> = {
  legs: { move: "squat", label: "Squat pattern" },
  hinge: { move: "hinge", label: "Hinge pattern" },
  push: { move: "press", label: "Push pattern" },
  pull: { move: "row", label: "Pull pattern" },
  delts: { move: "raise", label: "Shoulders" },
  arms: { move: "curl", label: "Arms" },
  core: { move: "crunch", label: "Core" },
};
