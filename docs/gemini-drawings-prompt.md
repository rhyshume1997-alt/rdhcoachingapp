# Prompt for Gemini (Nano Banana): new line drawings that match the ones we already have

Attach 4–5 of the existing drawings as style references first: `public/look/barbell.webp`, `kettlebell.webp`, `clipboard.webp`, `notebook.webp`, `plate.webp`. They're the look to match. Then paste everything below the line. One image per drawing, one at a time.

---

Draw new spot illustrations that match the attached ones exactly: same hand, same line weight, same level of detail.

## Style (must match the references)
- Dark ink line drawing on a plain, flat, off-white paper background. Nothing else on the sheet.
- One ink colour (near-black), no colour, no fill shading, no gradients, no drop shadows, no texture on the paper, no frame or border.
- A loose, confident pen line with light hatching only where the references have it.
- A single object (or one small, tidy group), centred, with a wide empty margin all round (at least 15% on every side).
- Square image, 1536 × 1536 px, JPEG.
- No text, numbers, letters or logos anywhere in the image.
- No people, faces, hands or body parts.
- No gym clichés like flames, lightning, trophies, muscle arms or medals.

## The 12 drawings (name each file exactly as shown)
1. `draw-rack.jpeg`: an empty squat rack with an unloaded barbell on the hooks. Used for "no sessions logged yet".
2. `draw-stopwatch.jpeg`: a plain hand stopwatch. Used for "no PBs yet" and the rest timer.
3. `draw-tape.jpeg`: a retractable tape measure, partly pulled out. Used for "no progress yet".
4. `draw-bowl.jpeg`: an empty bowl with a spoon resting in it. Used for "no food logged yet". No steam, no food, no scales.
5. `draw-folder.jpeg`: a paper folder with one sheet peeking out. Used for "no files from Rhys yet".
6. `draw-plug.jpeg`: a two-pin plug lying beside a socket, not connected. Used for "offline".
7. `draw-chain.jpeg`: one chain link, slightly open. Used for "something didn't save".
8. `draw-bench.jpeg`: a flat gym bench with a folded towel on it. Used for rest day.
9. `draw-mug.jpeg`: a plain mug of tea. Used for rest day and "all done this week".
10. `draw-kettlebells.jpeg`: three identical kettlebells in a row, evenly spaced. Used for group coaching.
11. `draw-chalk.jpeg`: a small bowl of chalk with a chalky hand-print-free rim. Used for a new personal best.
12. `draw-box.jpeg`: a wooden plyo box. Used for "block complete".

## Quality checks before you send each one
- Is the background flat off-white with no vignette or paper texture?
- Is the ink a single dark colour with no grey fill?
- Is there empty margin on every side?
- Is there any text or any part of a person? If yes, redraw it.
- Does it look like the same artist drew it as the references? If not, redraw it.

Send the finished drawings as separate downloadable JPEG files with the exact names above.

---

## Notes for Rhys (not part of the prompt)
- Save the files into a folder, then run `node scripts/look-assets.mjs <that folder>`. It turns each drawing into a transparent mask, so it takes your theme colour and works in light and dark.
- Tell Claude when they're ready and the new names get added to `scripts/look-assets.mjs` and the `Drawing` component.
