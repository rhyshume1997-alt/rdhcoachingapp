import { Composition } from "remotion";
import { Clip, FPS, FRAMES, SIZE, clips } from "./Mascot";

/** One composition per clip. Rendered to PNG frames and packed into sprite sheets by build-sprites.mjs. */
export const RemotionRoot: React.FC = () => (
  <>
    {Object.keys(clips).map((id) => (
      <Composition key={id} id={id} component={Clip} defaultProps={{ clip: id }} durationInFrames={FRAMES} fps={FPS} width={SIZE} height={SIZE} />
    ))}
  </>
);
