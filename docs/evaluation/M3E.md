# M3E history and abstention study

**Keep M2 as the production and competition-demo baseline.** Under the frozen temporal-priority rubric, the scripted history selector matched 36 of 36 synthetic episodes. M2 and the M3D ranked selector each matched 19. Both preregistered gates passed. The result supports another offline study with human-adjudicated labels. Live-provider quality and benefit remain unmeasured.

## Design and reproduction

The preregistration was committed at `196f71e` before generating episodes. The raw windows, design labels and independent blind re-label were frozen at `a61cf5d` before implementing or running the selector. Hash checks bind the runner to the three manifests. The blind AI reviewer agreed on 36/36 primary decisions and 12/12 abstention reasons. It received the raw observations, thresholds and protocol alone. The implementing author knew the rubric and fixture design. [Protocol](M3E-PROTOCOL-v1.md) · [Corpus and review](../../evaluation/m3e/v1) · [Machine-readable reference run](m3e-v1-reference.json)

Use Node 22 and install the locked dependencies with `npm ci`. From the repository root run

```sh
npm run --silent --offline evaluate:history > history.json
npm run --silent --offline evaluate:holdout > m3d.json
npm run --silent --offline evaluate:provider > m3c.json
```

The first command exits nonzero on a failed engineering gate. Read `researchPassed` for the separate study decision. Two consecutive runs reproduced every per-episode decision, citation, comparison and fault outcome. Wall-clock timings vary. The reference run used Node v22.23.5.

## Contract

`synthetic-history/v1` contains at most four frames, a synthetic source, and the three inclusive thresholds with units. Each frame carries a replay timestamp and one value or explicit null per metric, with its canonical observation ID. IDs resolve within the current episode. The adapter receives only this projection and an abort signal. No labels, request counts, text fields, customers or credentials enter it. The largest input measured 953 UTF-8 bytes. [Contract and selector](../../evaluation/m3e/history.ts)

The history response carries an approval requirement and a closed decision. An investigation names one existing read-only check. A monitoring decision cites the complete healthy terminal snapshot. An abstention carries an ambiguous or insufficient reason and the available evidence. Other decisions cite the retained window, including null markers when relevant. A second implementation checks the proposed decision against the original measurements, scanning forward to track active runs. A malformed result, thrown exception or timeout returns the exact M2 assessment captured from that dispatch, with its fault reason recorded separately. An accepted abstention survives delivery. All M3E code is outside the HTTP and dashboard entry points.

## Results

| Episode-level measure | M2 | M3D ranked | History v1 |
|---|---:|---:|---:|
| Correct primary decision | 19/36 | 19/36 | 36/36 |
| Healthy / recovered | 6/6 | 6/6 | 6/6 |
| Single-signal | 6/6 | 6/6 | 6/6 |
| Multiple active signals | 5/12 | 5/12 | 12/12 |
| Ambiguous | 0/6 | 0/6 | 6/6 |
| Insufficient | 2/6 | 2/6 | 6/6 |
| Citation-valid and grounded responses | 36/36 | 36/36 | 36/36 |
| Verified references across responses | 102 | 102 | 333 |
| Abstention precision | 2/2 | 2/2 | 12/12 |
| Abstention recall | 2/12 | 2/12 | 12/12 |
| Incorrect concrete investigations / all episodes | 17/36 | 17/36 | 0/36 |
| Concrete investigations on required abstentions | 10/12 | 10/12 | 0/12 |
| Local latency p50 / p95 (ms) | 0.003 / 0.006 | 0.017 / 0.075 | 0.033 / 0.075 |

Accuracy credits the investigation or abstention actually delivered. M2 and M3D each had two true abstentions, zero false positives and ten misses. History had twelve true abstentions, zero false positives and zero misses. Grounding confirms support for an observed breach or reason. A supported secondary check can still miss the primary. Per-arm latency used 180 measured dispatches with one warmup and five rotating-order measured rounds per episode. All 36 episodes repeated identically in each arm.

| Paired accuracy | Wins | Losses | Ties | Gain (pp) | 95% interval (pp) |
|---|---:|---:|---:|---:|---:|
| History vs M2 | 17 | 0 | 19 | +47.22 | +38.89 to +55.56 |
| History vs M3D ranked | 17 | 0 | 19 | +47.22 | +38.89 to +55.56 |
| M3D ranked vs M2 | 0 | 0 | 36 | 0 | 0 to 0 |

The 10,000 seeded bootstrap draws resample clusters within strata and retain both members of a matched pair. The intervals describe sensitivity to this designed corpus.

**CPU and latency.** Episodes h13 and h14 both finish at 16:30 with 86% CPU and 501 ms latency. Both metrics are below threshold at 16:15 in the retained window. In h13 CPU crosses at 16:20 and latency follows at 16:25. In h14 the order reverses. Both snapshot controls choose workload twice. History chooses workload for h13 and traces for h14. The other five pairs test reversals, including episodes with three final breaches.

## Faults and regression evidence

- All 73 fault probes restored M2 exactly, with one dispatch each. These comprised 36 malformed outputs, 36 exceptions and one real deadline. The deadline cancelled the adapter at 2,001.46 ms. Tests also cover a provider that resolves from its abort listener, a caller changing its samples mid-request, unknown citations and fields, duplicate citations, and the empty window.
- Typecheck, ESLint and 127 Vitest tests passed. The M3C rerun preserved 4/4 M2 primary hits, 3/4 first-eligible hits and 32/32 correct fault recoveries. M3D retained 20/32 primary hits for every arm and 65/65 fault recoveries.
- Seven Chromium browser tests passed against the built demo and Node preview. Supplemental axe-core 4.14.1 scans found zero automated violations on desktop English and 320 px mobile Bahasa Melayu, after confirmation and offline failure. The rehearsal observed no off-origin requests, page exceptions or horizontal overflow at 320, 360, 390, 768 and 820 px. Physical-device and manual screen-reader testing remain unverified.
- Two production builds were byte-identical and matched the retained M3D build. The dependency audit reported zero known advisories. App source, Node handler, package dependencies and lockfile stayed unchanged. [Competition walkthrough](../M3B_WALKTHROUGH.md)

## Limits and M3F recommendation

This is a test of a hand-coded triage convention. The selector and its validator both implement that convention. A perfect score measures agreement with the frozen labels, without establishing causation or investigator usefulness. The comparison changes two things together: access to history and the ability to deliver an abstention. The controls cannot express ambiguous abstention through their shipped selection contract. Replay clock ranges also correlate with stratum. The current policy uses elapsed spacing and order only, but a learned policy could exploit that correlation.

For M3F, freeze new clock-randomized windows with noise, missingness and left-censored onsets. Have independent human reviewers label acceptable first investigations and record disagreement before scoring. Run a 2×2 offline comparison crossing snapshot/history inputs with implicit/explicit abstention. Keep live inference disabled pending evidence of investigator benefit.
