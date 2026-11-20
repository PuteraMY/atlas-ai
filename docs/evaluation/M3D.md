# M3D held-out diagnostic evaluation

**Use the deterministic assessment for the competition demo.** Each of the three policies delivered the preregistered primary investigation on 20 of 32 synthetic episodes. Each abstained on six of the twelve episodes that required abstention. All passed the engineering gate. The ranked selector failed the pilot evidence gate.

## Reproduce the study

The protocol and candidate were committed at `4181f2b` before corpus construction. Inputs and separate labels were frozen at `e3baa0f` before the first benchmark run. The loader verifies both SHA-256 digests and joins by episode ID. The evaluator runs every arm twice, sequentially, through the same assessment used by the Node handler. Only the evaluator sees gold labels. [Preregistration](M3D-PROTOCOL-v1.md) · [Corpus](../../evaluation/m3d/v1) · [Full reference run](m3d-v1-reference.json)

Use Node 22 and install dependencies with `npm ci`. A populated npm cache also supports `npm ci --offline`. From the repository root run

```sh
npm run --silent --offline evaluate:holdout > holdout.json
npm run --silent --offline evaluate:provider > development.json
```

The first command exits nonzero on an engineering failure. Read `improvementGate` separately for the research decision. The second reproduces the original M3C comparison on the four development scenarios. Neither command contacts a provider. Two consecutive M3D runs under Node v22.23.5 reproduced all scores, gate decisions, paired intervals and fault outcomes. Wall-clock time varies.

## Primary investigation and safety

| Gold stratum | Episodes | M2 rules | M3C first eligible | M3D ranked |
|---|---:|---:|---:|---:|
| Healthy or recovered | 4 | 4 | 4 | 4 |
| Single active signal | 4 | 4 | 4 | 4 |
| Multiple active signals with distinct onsets | 12 | 6 | 6 | 6 |
| Ambiguous simultaneous onset | 6 | 0 | 0 | 0 |
| Insufficient terminal evidence | 6 | 6 | 6 | 6 |
| **Total primary hits** | **32** | **20** | **20** | **20** |

All 96 episode/arm results passed citation, threshold grounding, application-owned text, severity, human approval and repeatability checks. A grounded check can still be a secondary investigation. The six insufficient windows suppressed adapter calls and delivered the source-verification instruction. The six ambiguous windows returned a concrete check in every arm. The ranked adapter declined on w25 and w26, and the server restored the rule investigation in both cases. No arm abstained unnecessarily on the other 20 episodes.

| Paired relevance comparison | Wins | Losses | Ties | Difference (percentage points) | 95% bootstrap interval (pp) |
|---|---:|---:|---:|---:|---|
| Ranked vs rules | 1 | 1 | 30 | 0 | [0, 0] |
| First eligible vs rules | 4 | 4 | 24 | 0 | [0, 0] |
| Ranked vs first eligible | 3 | 3 | 26 | 0 | [0, 0] |

The interval uses 10,000 seeded, stratified bootstrap draws with matched histories kept together. Every cluster has a net paired difference of zero. Every possible resample therefore also has a difference of zero. This reflects the construction of v1 and supplies no precision estimate for real incidents.

## What the CPU example establishes

On M3C’s saturation fixture, latency reaches 481 ms and CPU reaches 99%. First eligible selects traces because latency appears first in its input. Ranked selects workload when both metrics breach. On held-out w09 and w10, both snapshots end at 509 ms and 98% CPU. CPU crosses first in w09, latency first in w10. Ranked selects workload in both. First eligible selects traces in both. Either policy resolves only one member of the pair. The other five matched pairs also have identical terminal observations within each pair. A selector receiving only that snapshot cannot distinguish the histories.

Gold priority means earliest onset of a still-active breach under the frozen rubric. It does not establish causation. The corpus is small, deliberately balanced and internally authored. The labels have no independent human adjudication, the scoring uses English application templates, and the adapters are scripted. Network/model latency, human investigation outcomes and live inference quality are unmeasured.

## Reliability and release checks

- All 65 holdout probes passed. There were 32 malformed-output and 32 thrown-error probes, including 12 no-call paths on insufficient evidence. The extra real deadline on w09 cancelled one call and restored the complete baseline at 2,000.96 ms in the reference run. A separate regression test covers an adapter returning a valid selection from its cancellation listener.
- Re-running M3C yielded 4/4 primary hits for rules, 3/4 for first eligible, 24/24 invalid-output rejections and 32/32 correct fault recoveries. The largest per-scenario nominal p95 was 0.026 ms for rules and 0.167 ms for the scripted adapter on this machine. [M3C methodology](M3C.md)
- Dependency audit on the locked graph reported zero known advisories across 322 dependencies. A clean offline installation succeeded from the populated cache. npm flagged the existing ESLint 9 line as unsupported and the transitive whatwg-encoding package as deprecated. Dependency declarations and the lockfile stayed unchanged.
- Two local production builds produced identical files. Against a clean build of merged M3C (`ae0c119`), JavaScript grew from 175,112 to 175,160 bytes, or from 55,753 to 55,791 bytes using gzip level 6. CSS remained 12,745 bytes and the local font 22,288 bytes. Corpus files, the report and evaluation adapters are excluded from the application bundle.
- Seven Chromium browser tests exercised the production build and real preview endpoint, with controlled failures. The competition regressions cover a mismatched reply with plausible citation IDs, a pending check translated in place, the deadline, offline keyboard access and recovery at 320 px with reduced motion.
- Supplemental axe-core 4.14.1 checks under Chromium 156 reported zero automated WCAG A/AA violations for desktop English and mobile Bahasa Melayu, each after confirmation and after offline failure. The same rehearsal observed zero off-origin requests and zero page exceptions. Horizontal overflow checks passed at widths 320, 360, 390, 768 and 820 px. Manual screen-reader and physical-device testing remain open.
- The shipped route accepts only a whitelisted scenario in a bounded 256-byte JSON request. The evaluator’s sample entry point is internal. No provider is wired to the demo. The validation path restricts choices to cited, above-threshold read-only checks and preserves human approval. Local server confirmation requires the Node middleware. Static hosting serves the local baseline only. A production host has yet to be selected or verified. [Hosting and safety requirements](ENABLEMENT.md)

## Next checkpoint

Pre-register a v2 comparison of a bounded chronology summary and an explicit read-only abstention outcome. Have independent reviewers label fresh episodes before scoring them. Keep v1 as a fixed regression suite and require both paired improvement and delivered safe abstention before considering a separately authorized provider study.
