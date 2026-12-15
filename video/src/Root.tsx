import { Composition } from "remotion";
import { CLIP_FRAMES, ExerciseClip, type ExerciseClipProps } from "./ExerciseClip";

const sample: ExerciseClipProps = {
  name: "Goblet squat",
  pattern: "legs",
  equipment: "Dumbbell",
  muscles: "Quads, glutes",
  cues: ["Hold the bell at your chest", "Sit between your heels"],
};

export const RemotionRoot: React.FC = () => (
  <Composition id="ExerciseClip" component={ExerciseClip} durationInFrames={CLIP_FRAMES} fps={30} width={720} height={1280} defaultProps={sample} />
);
