# Prompt for Gemini (Nano Banana): everything we need, in one go

How to use: open a fresh chat. If Gemini can open the GitHub link below, you don't need to attach anything. If not, attach 5 of the existing drawings as style references: `public/look/barbell.webp`, `kettlebell.webp`, `clipboard.webp`, `notebook.webp`, `plate.webp`, and the sign-in photo `public/look/signin-light-1600.webp`. Then paste everything below the line. Ask for Part 1 first, check it, then ask for the next part. One file per image.

---

You're helping finish a mobile coaching app for a UK strength coach. I need finished files, not descriptions. Match the attached references exactly. Do each part separately when I ask for it.

## Look at the app first
The code is public on GitHub: https://github.com/rhyshume1997-alt/rdhcoachingapp (default branch `main`). Read these before you draw anything, so the new assets fit:
- `CLAUDE.md`, the "Design rules" section: colours, fonts, radii and the things we never do.
- `docs/03-design-system.md`: the full design system and the copy voice.
- `src/app/globals.css`: the actual colour tokens for light and dark.
- `src/lib/accents.ts`: the accent colours people can pick (so SVG accents must follow `--accent`).
- `src/components/brand/Drawing.tsx` and `public/look/`: how the existing line drawings are used (as masks coloured by the theme).
- `src/components/client/icons.tsx`: the existing icon set the new icons must sit beside.
- The existing drawings, to copy the style: https://raw.githubusercontent.com/rhyshume1997-alt/rdhcoachingapp/main/public/look/barbell.webp (also `kettlebell.webp`, `clipboard.webp`, `notebook.webp`, `plate.webp` in the same folder) and the sign-in photo `signin-light-1600.webp`.
If you can't open links, tell me and I'll attach the files instead. Don't guess what the app looks like.

## House rules for everything
- No people, faces, hands or body parts in any image. Objects only.
- No text, letters, numbers or logos in any image.
- Warm neutral palette only (off-white paper, near-black ink, soft warm greys, one soft blue only where I say so). No purple, no gradients, no glass effects, no gold, no neon.
- No gym clichés: no flames, lightning, trophies, medals, flexed arms, confetti or stars.
- Everything must work in both a light and a dark theme.
- Give me each file as a separate download with the exact filename shown.

## Part 1: line drawings (12 files, JPEG, 1536 × 1536)
Dark ink line drawing on a flat, plain off-white background, same hand, line weight and detail as the references. One object (or one tidy group), centred, with at least 15% empty margin on every side. No colour, no shading, no paper texture, no border.

1. `draw-rack.jpeg`: an empty squat rack with an unloaded barbell on the hooks.
2. `draw-stopwatch.jpeg`: a plain hand stopwatch.
3. `draw-tape.jpeg`: a retractable tape measure, partly pulled out.
4. `draw-bowl.jpeg`: an empty bowl with a spoon resting in it. No steam, food or scales.
5. `draw-folder.jpeg`: a paper folder with one sheet peeking out.
6. `draw-plug.jpeg`: a two-pin plug lying beside a socket, not connected.
7. `draw-chain.jpeg`: one chain link, slightly open.
8. `draw-bench.jpeg`: a flat gym bench with a folded towel on it.
9. `draw-mug.jpeg`: a plain mug of tea.
10. `draw-kettlebells.jpeg`: three identical kettlebells in a row, evenly spaced.
11. `draw-chalk.jpeg`: a small bowl of gym chalk.
12. `draw-box.jpeg`: a wooden plyo box.

## Part 2: six exercise icons (SVG code, 24 × 24)
Give me each as a complete, clean `.svg` file I can paste in. Rules:
- `viewBox="0 0 24 24"`, `fill="none"`, `stroke="currentColor"`, `stroke-width="1.5"`, `stroke-linecap="round"`, `stroke-linejoin="round"`.
- No hard-coded colours, no gradients, no `<style>`, no ids, no text, no embedded images.
- Equipment only, never a human figure. Keep every shape inside a 2px safe margin.
- Make them look like one family: same stroke, same corner rounding, same level of detail.

Files: `ex-squat.svg` (rack uprights with a bar across), `ex-hinge.svg` (barbell resting on two floor plates), `ex-push.svg` (flat bench with a bar above), `ex-pull.svg` (overhead bar with a downward arrow), `ex-carry.svg` (two kettlebells side by side), `ex-core.svg` (a vertical plumb line between two parallel brackets).

## Part 3: eight empty-state and moment illustrations (SVG code, 120 × 80)
Same rules as Part 2 but `viewBox="0 0 120 80"` and up to three stroke widths (1, 1.5 and 2). Use `currentColor` for everything. For the one accent detail in each, give that element the attribute `class="accent"` (I'll colour it with the user's chosen accent). Give me each as a complete `.svg` file.

Files and subjects: `empty-sessions.svg` (an unloaded barbell on a rack), `empty-pbs.svg` (a ruler with one open diamond marker above the first tick), `empty-checkins.svg` (a clipboard with ruled lines), `empty-offline.svg` (a plug beside a socket with a small tick, `accent` on the tick), `empty-error.svg` (an open ring with a vertical bar, `accent` on the bar), `done-week.svg` (a row of five closed squares, `accent` on the last), `done-block.svg` (a rectangle divided into four week columns with a corner tick, `accent` on the tick), `group-welcome.svg` (three equal horizontal bars stacked, `accent` on the middle one).

## Part 4: four object photographs (JPEG, no people)
Photoreal but quiet: natural window light, warm neutral tones, shallow depth of field, no branding, no text, no people, no hands. These stand in until I take my own, so they must look believable and un-staged, not like stock photos.
- `photo-signin-barbell.jpeg`: a knurled steel barbell resting on a chalk-dusted J-hook in an empty gym, shot vertically 9:16, with calm empty space in the top 30% and bottom 25%.
- `photo-notebook.jpeg`: an open paper training notebook with a pen and a stopwatch, from directly above on a warm wooden desk, 16:9, with no readable writing (pencil scribbles only).
- `photo-group-lanes.jpeg`: three matching kettlebells lined up in parallel lanes on a rubber gym floor, 4:5.
- `photo-rest-bench.jpeg`: an empty flat bench in soft morning light, 4:5, calm and unhurried.

## Part 5: four short UI sounds (Web Audio code)
For each, give me a short plain JavaScript function `playX(ctx)` that takes an `AudioContext`, makes the sound with oscillators and gain envelopes only (no audio files), and stays under 150 ms. They're off by default, quiet, dry and never celebratory (no chimes with a tail, no cheering, no music).
`playSetTick` (a dry wood-block click, about 55 ms), `playHabit` (a soft two-step tick, about 110 ms), `playPb` (a short, grounded three-note rise with a fast decay, about 145 ms), `playRestDone` (a gentle double tap, about 140 ms). Keep the peak gain at or under 0.15 and use a gentle low-pass filter on each.

## Check each file before sending
- Part 1 and 4: any text, letters, people or hands? If so, redraw.
- Part 1: flat off-white background, one ink colour, wide margins?
- Part 2 and 3: no hard-coded colours, valid SVG, shapes inside the margin?
- Part 5: under 150 ms, quiet, no tail?
- Does it look like the same artist made every part?

---

## Notes for Rhys (not part of the prompt)
- Part 1 drawings: put the JPEGs in a folder and tell Claude. They get added to `scripts/look-assets.mjs` and the `Drawing` component and become theme-aware masks.
- Parts 2 and 3: send the SVG files to Claude. They go in as components that follow the theme and the chosen accent.
- Part 4 photos are stand-ins. Your own photos replace them later.
- Part 5 sounds go in through the existing `useFeedback` settings, off by default.
- The only photos left that must be you are your portrait and the "you writing a programme" shot.
