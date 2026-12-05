# 10 · Datasets, licences and platform facts

## Exercise data
| Source | Licence | Use? |
|---|---|---|
| **Own library (Rhys)** | Owned | Yes: primary. Film your own demos. |
| yuhonas/free-exercise-db (800+ exercises, JSON + images) | Unlicense (public domain dedication) | Yes, for names, muscles and instructions. Images: light provenance check first (it derives from wrkout/exercises.json). |
| wger | Data CC-BY-SA (per entry); code AGPL | Possible, but each item needs attribution and share-alike. Avoid mixing into your own library unless the attribution UI is built. |
| ExerciseDB / AscendAPI | Proprietary. Terms **forbid storing or caching** the data and media. | **No.** |
| MuscleWiki, ExRx, YouTube creators | Proprietary | **No.** Do not scrape or copy demo videos. |

## Food composition (used by meal plans)
| Source | Licence | Notes |
|---|---|---|
| **CoFID 2021** (McCance & Widdowson, UK) | Open Government Licence v3 | UK foods, 2,887 items. Attribution required. |
| **USDA FoodData Central** | CC0 | Large and US-centric |
| Open Food Facts | ODbL + DbCL; images CC-BY-SA | Barcoded products. Share-alike applies to a derived public database. |
| MyFitnessPal | n/a | **Excluded by the brief.** |

The rule: **nutritional values are never invented.** Every `food` row needs `source` and `source_ref`. Custom recipes compute from sourced ingredients only.

**In use now:** 60 CoFID 2021 foods (sheet "1.3 Proximates"), extracted by `scripts/cofid-extract.py` into `src/data/cofid-foods.json`. The file records the source spreadsheet's sha256 so anyone can re-run it and get the same numbers. Trace values ("Tr") are stored as 0 and listed per food; foods with "N" (not measured) for protein, fat, carbs or kcal are skipped. Attribution, shown under every plan: "McCance and Widdowson's The Composition of Foods Integrated Dataset 2021 (Public Health England). Contains public sector information licensed under the Open Government Licence v3.0."

**Label foods:** branded products (whey isn't in CoFID) are entered by Rhys per 100g from the packet, with `source = 'label'` and the product named in `source_ref`. They must add up (4/4/9 within the larger of 20 kcal or 15%). USDA and Open Food Facts aren't used yet.

## Weight comparison objects
- `src/domain/training/weight-objects.json`: 30 objects, each with a source and a typical mass.
- Comparisons are shown only between 0.9× and 6×, so the numbers stay believable.
- Every comparison carries the caption "every working rep added together, not one lift".

## Platform facts that shape the design
- **iOS has no Vibration API.** The iOS 18+ switch tick is the only web haptic. See [06-platform-feedback.md](06-platform-feedback.md).
- **Web Push on iOS works only for home-screen apps** (16.4+), and permission must come from a tap.
- **IndexedDB on iOS.**
  - Safari tabs can lose script storage after 7 days without interaction.
  - Home-screen apps are effectively exempt.
  - `navigator.storage.persist()` is granted heuristically.
  - Conclusion: the outbox syncs eagerly, and the server is the record.
- **Vercel Hobby** is non-commercial (see D-1).
- **Motion bundle size.** The full `motion` component measured ~55 kB gzip. `LazyMotion` + `m` is ~6.7 kB initial. Phase 1 switches client routes to `LazyMotion` for faster first load.
