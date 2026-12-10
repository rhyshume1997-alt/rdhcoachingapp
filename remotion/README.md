# RDH mascot clips

An original little lifter, drawn in flat SVG shapes in the app's brand colours, animated with
[Remotion](https://www.remotion.dev). Five 1.5-second clips, 30 frames at 20fps:

| Clip       | Plays for                 |
| ---------- | ------------------------- |
| `fistPump` | a personal record         |
| `overhead` | a level-up                |
| `badge`    | a new badge               |
| `jump`     | hitting one of Rhys's targets |
| `thumbsUp` | a check-in sent           |

This folder is **not part of the app**. It is excluded from the app's `tsconfig`, the Docker image and
the Next build. The app only gets the rendered sprite sheets in `public/celebrate/<clip>.webp`.

```bash
npm install
npm run dev       # Remotion Studio, to tweak the poses
npm run sprites   # render every clip and pack it into ../public/celebrate/*.webp
```

`build-sprites.mjs` renders transparent PNG frames and packs each clip into a one-row lossy WebP
with alpha (224px frames, shown at 112px). The app steps through the row with a CSS transform, so
there's no video player, it works on iOS Safari (no transparent WebM needed) and a tap can stop it
on any frame. Timing lives in `src/lib/motion/tokens.ts` (`mascot`).

Remotion is free for individuals and companies of up to 3 people, which covers Rhys as a sole
trader. See https://www.remotion.dev/license.
