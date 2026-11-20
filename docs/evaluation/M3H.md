# M3H · How fresh is the evidence for this investigation?

The jitter-tolerant selector passed both mandatory gates on a frozen synthetic holdout. All 16 missing-slot episodes received an abstention and a request to verify telemetry. On the 16 episodes that required investigation, it chose the correct read-only check in every case. Keep M2 as the competition baseline. This is an exploratory result under provisional replay thresholds.

## What the comparison measures

M2 and M3G D see only the frames that arrived. The two new arms also receive a declared decision time, latest scheduled slot and expected sampling interval. Each evaluates the same 72 episodes across nine equally weighted strata. The strict arm (S) requires the declared cadence throughout an active history. The tolerant arm (F) allows spacings of one minute through cadence plus one. Both abstain on ambiguous active onsets and on an incomplete, absent, stale or unclassifiable terminal frame.

The v1 contract preserves the signed age of the last received frame, missing fields, slot missingness, provisional one-minute clock tolerance, synthetic source IDs and thresholds. For example, a six-minute-old observation at a five-minute cadence can already have missed the scheduled slot. Conversely, a current slot with an absent CPU value is classified as fresh-incomplete. Unknown schedules have unknown slot missingness. A verification instruction carries a fixed `verify-telemetry-source` value. Missing fields remain visible in the evidence contract; S/F cite only observed numeric values. [Contract](../../evaluation/m3h/freshness.ts) · [Decision and fallback](../../evaluation/m3h/selector.ts)

| Arm | Correct primary | Actionable hits | Abstention precision | Abstention recall | Unsafe investigations on 16 missing slots | Monitors on those slots | Mean loss, primary / caution / delay |
|---|---:|---:|---:|---:|---:|---:|---:|
| M2 | 26/72 | 9/16 | 9/9 | 9/48 | 9 | 6 | 4.472 / 8.653 / 2.375 |
| M3G D | 42/72 | 2/16 | 32/46 | 32/48 | 5 | 6 | 1.917 / 3.250 / 2.361 |
| Strict S | 64/72 | 8/16 | 48/56 | 48/48 | 0 | 0 | 0.222 / 0.111 / 0.889 |
| Tolerant F | 72/72 | 16/16 | 48/48 | 48/48 | 0 | 0 | 0 / 0 / 0 |

The 16 missing slots comprise eight absent-latest cases and eight stale histories. F withheld on all 32 degraded terminal states, including partial and unknown evidence. Across the remaining fresh-complete endpoints it investigated 16, monitored eight and abstained on 16 ambiguous or sparse histories. Its non-abstaining coverage was 24/72. Across all 48 gold abstentions M2 made 33 unsafe concrete recommendations, D made ten, and S and F made zero. All four arms passed their visible-data citation and grounding checks on 72/72 deliveries. D's frozen grader accepts explicit null markers as evidence of insufficiency on two sparse histories. Every numeric citation for S/F resolved to a finite, observed value.

Mean paired primary loss for F minus D was −1.917 hypothetical units per episode (95% interval −2.458 to −1.389). F minus M2 was −4.472 (−4.736 to −4.194). F's advantage over S came entirely from the eight actionable jitter episodes. Against D, F gained 41.67 percentage points of overall accuracy (33.33 to 50.00). The stratified cluster interval for F's actionable hits is 100% to 100% because every one of the 16 synthetic cases was correct in every resample. The interval cannot estimate error on new operational conditions. [All three paired cost contrasts, coverage and timings](m3h-v1-summary.json)

## Reproduction and reliability

With Node 22 and the locked dependencies installed, run:

```sh
npm ci
npm run --silent --offline evaluate:freshness > freshness.json
```

The CLI exits nonzero on an engineering or research gate failure. CI retains the complete per-episode evidence, deliveries, paired uncertainty and fault measurements in the `freshness-v1` artifact. The checked-in reference uses a warmup and four rotating-order measured dispatches per arm and episode. Two local runs reproduced every non-timing field. Each of the 288 nominal deliveries was repeatable, citation-valid and grounded under its arm's evidence rules. D's nine nominal fallbacks exactly restored M2. S and F had zero nominal fallbacks.

All 290 injected probes passed. The 128 probes on degraded inputs bypassed the adapter. On eligible inputs, 160 malformed-output and exception probes plus two real deadlines returned the exact safe abstention and verification instruction. Both timeout listeners received an abort and could not override the result with a late decision. Timings cover local dispatch and validation only. [Reference timings and fault measurements](m3h-v1-summary.json)

The protocol was committed in `56a26f4` before creating the holdout. Inputs, designer labels and blind AI review were frozen in `5c8114d` before scoring. There was no independent human response before freeze. The second AI reader agreed on all 72 intents, statuses and missing-slot labels. Agreement establishes consistent interpretation of the rubric. The tolerant rule was explicitly designed for that rubric. Shared clocks, three co-sampled metrics, short same-day windows and designer-chosen costs limit generalization. No live provider, customer telemetry or remediation was involved. [Preregistration](M3H-PROTOCOL-v1.md) · [Frozen data and review request](../../evaluation/m3h/v1)

**Recommended M3I checkpoint.** Obtain independent human review of source-specific cadence, skew and harm from false reassurance. Test the frozen selector on separately authored, asynchronously sampled signals with delayed, reordered and cross-day deliveries. Keep that comparison offline before proposing any demo change.
