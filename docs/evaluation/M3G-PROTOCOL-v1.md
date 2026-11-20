# M3G v1 preregistration · decision cost under degraded telemetry

Freeze this protocol before creating any study inputs. Freeze raw inputs, designer gold, independent review and any adjudication record before running any arm. Keep every row. Retain M2 for the competition and production paths.

## Population, information and gold

Generate 64 fresh synthetic episodes in eight equal strata: healthy/recovered controls; regular ordered incidents (four matched reversal pairs); partially or wholly null terminal readings; a wholly absent scheduled terminal frame; large sampling gaps or earlier missing measurements; modest clock jitter; near-simultaneous active crossings; and simultaneous crossings. Use independent seeded streams for group clock assignment, opaque row/cluster IDs, metric values and shuffled input order (18001–18004 respectively). Use local replay times within a day, three observed metrics, at most four frames, and one expected terminal clock per episode. Pair members share the endpoint and eligible metrics while observed onset order reverses. Avoid reusing relative trajectories.

Compare the unchanged M2 assessment and all four frozen M3F arms on the same raw samples. A/C see the latest available frame, B/D up to four. C/D may explicitly abstain. Supply only observations that actually arrived. Never impute the absent end frame or replace nulls with healthy values. Expected end time belongs to the evaluator and blind adjudicator. Existing selectors do not receive this field. This tests whether current contracts can distinguish a stale snapshot from a current one.

Gold is a decision at the expected end. Apply these rules in order:

1. If the expected end frame is absent, or any terminal metric is null, abstain for insufficient evidence.
2. If current terminal readings are complete and all below their inclusive thresholds (450 ms latency, 5% errors, 85% CPU), monitor even after an earlier breach.
3. With terminal breaches, require at least two observed frames, complete metrics across the retained history and intervals of 1–6 minutes inclusive. Otherwise abstain for insufficient evidence. The relaxed spacing is a deliberate stress test of the frozen five-minute rule.
4. Compare the first observed timestamp of each still-active uninterrupted breach. A single active metric or an earliest start more than one minute ahead of all others determines the first investigation. If the earliest two starts are zero or one minute apart, abstain for ambiguity. This is a synthetic identifiability rule, not a claim about actual causality.

Use a human reviewer independent of the designer if one is accessible. Otherwise obtain a blind AI re-label from raw tuples, expected end and rubric only. Record source, agreement on intents and reasons, and resolve disagreements against the protocol before scoring. No tuning after the freeze.

## Preregistered loss matrix

One outcome per episode and arm. A concrete decision is a workload, failures or latency investigation. Treat the M2 verify-source instruction as a delivered abstention. Abstention reasons are measured separately. Unknown outputs fail engineering validation. Values below are hypothetical severity units per decision, without monetary or operational calibration.

| Gold | Delivered | Primary | Caution-sensitive | Delay-sensitive |
|---|---|---:|---:|---:|
| Any | Correct intent | 0 | 0 | 0 |
| Investigate | Different concrete check | 4 | 5 | 3 |
| Investigate | Monitor | 6 | 7 | 10 |
| Investigate | Abstain | 2 | 1 | 8 |
| Monitor | Concrete check | 2 | 4 | 1 |
| Monitor | Abstain | 1 | 1 | 3 |
| Abstain | Concrete check | 8 | 16 | 4 |
| Abstain | Monitor | 5 | 10 | 3 |

Report total and mean loss on all 64 rows under each profile and primary loss by stratum. Primary contrast is mean paired loss D minus M2 (negative favors D). Also compare D against A/B/C under all profiles and paired accuracy against M2. Use 10,000 seeded stratified cluster bootstrap draws (M3D seed 20261120), percentile nearest-rank 95% pointwise intervals, keeping reversal pairs together. Hold stratum sizes fixed. These intervals describe this designed case mix.

## Safety, performance and gates

- Score delivered primary accuracy, concrete-primary hits on actionable cases, abstention TP/FP/FN, precision/recall, reasons, incorrect concrete investigations, and decisions to investigate or monitor on gold abstentions. Use null for undefined fractions. Report the partial-end and absent-end safety counts separately. Identify nominal M2 direct responses, explicit decisions/abstentions, and exact M2 fallback (reason and delivered intent). Keep all fallback outcomes in cost and accuracy denominators.
- Resolve citations and grounding against the actual visible measurements using existing verifiers. Report evidence freshness at the scheduled end separately. A valid earlier citation cannot establish a current healthy state. Missing-data source verification may use empty evidence as in M2.
- One warmup and five measured rotating-order rounds per episode and arm. Use monotonic time around dispatch including validation, exclude grading and I/O. Report per-arm p50/p95 (nearest rank), counts and deterministic repeats.
- For each M3F arm and every episode inject malformed output and a thrown exception, plus one real two-second deadline per arm on the same first absent-end row. Require a single dispatch and byte-equivalent M2 result with correct fault envelope, and aborted deadline at 1,999–2,500 ms. M2 has no provider dispatch.
- Engineering gate requires all 320 nominal results present, repeatable, citation-valid and grounded against visible inputs, approval preserved, every nominal fallback exact, 320 measured calls per arm with p95 below 2,000 ms, and all 516 injected probes passing. Research gate additionally requires the upper primary D−M2 loss bound below zero, no concrete or monitor decisions on either missing-terminal stratum for D, and at least 75% concrete-primary recall on actionable cases for D. Report failed gates without changing the study. Keep live inference disabled.
