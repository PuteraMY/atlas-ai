# M3F preregistration · factorial attribution v1

Commit this document before constructing any v1 episode. Freeze raw inputs, designer gold and independent review before scoring any study arm. Publish all rows, faults and failed gates. Keep M2 serving the application. This offline experiment estimates the contribution of two changes under the M3E synthetic triage convention.

## Factors, policy and estimand

| Arm | Visible frames | Explicit abstention |
|---|---:|---|
| A | Terminal snapshot | Disabled |
| B | Last four | Disabled |
| C | Terminal snapshot | Enabled |
| D | Last four | Enabled |

All arms share one decision function, checks, inclusive M2 thresholds, validation boundary, citation conventions and fault recovery. Only projection length and permission to deliver an abstention vary. Project before invoking the selector or validator. The selector receives source-scoped evidence and thresholds only. No arm receives labels, episode IDs, cluster, input order, or a hidden count of earlier samples.

Every nominal episode has four visible-to-history frames and a complete terminal snapshot. If the terminal readings are all below threshold, monitor. Otherwise consider metrics at or above threshold. On complete five-minute histories prioritize the earliest start of the currently uninterrupted active runs. A single visible frame supplies no onset ordering, so all terminal breaches tie for earliest. A single active metric in a snapshot is unambiguous. On an incomplete or irregular visible history, all terminally active metrics are candidates and the reason is insufficient. Tied earliest candidates with usable observations give the reason ambiguous. An enabled arm delivers an abstention for either reason. A disabled arm instead resolves the candidates using the fixed errors, CPU, latency priority. A unique candidate without an insufficiency flag produces its read-only check. Always cite the visible window for active incidents and only the terminal frame for healthy controls. Invalid or unsupported output, exceptions and deadline expiry restore the exact M2 response with a separate fault reason. These faults are outside nominal scoring.

Gold is defined from the complete four-frame episode using the M3E convention, including explicit ambiguity and insufficiency. Accuracy scores the delivered intent, counting either abstention reason as an abstention. Report reason agreement separately. Grounding is with respect to the arm's visible evidence and cannot certify full-episode priority.

## Sampling, integrity and adjudication

Create 48 previously unused synthetic episodes: eight healthy/recovered controls, eight single incidents, sixteen ordered multi-signal incidents in eight matched pairs, eight ambiguous ties and eight insufficient histories with prior missing values or cadence gaps. Include at least four CPU/latency pairs, equality at thresholds, recovery and recurrent breaches. Pair members share terminal readings and clocks but reverse earliest active onset. Give each singleton or matched cluster a randomly assigned start minute independently of its intended label and use separate seeded streams for opaque IDs and row order. Seeds for clocks, identifiers and order are 16001, 16002 and 16003. Preserve relative times. Test invariance to a uniform clock shift and episode renaming. No empty or incomplete terminal snapshots in the nominal denominator.

Author gold from episode designs. Seek an independent human reviewer if already available. Otherwise commission a fresh blind AI re-label from only raw inputs and this protocol. Log agreement, type of reviewer and any disagreements. Resolve discrepancies against the published rubric before scoring and retain both original judgments. No retuning or exclusions after freeze.

## Measures and acceptance

1. For every arm report primary hits overall/by stratum, valid citation sets and independently grounded responses, delivered abstention TP/FP/FN, precision/recall, correct reasons, incorrect concrete investigations per episode and investigations on required abstentions. Undefined denominators yield null. Run one warmup and four measured rotating-order rounds per episode per arm. Verify identical responses, record local dispatch+validation p50/p95 using nearest ranks; exclude grading, faults and I/O.
2. Score binary primary correctness on each episode. Report the four simple differences B−A, D−C, C−A, D−B and the combined D−A. Main effects are [(B−A)+(D−C)]/2 for history and [(C−A)+(D−B)]/2 for abstention. The primary interaction is (D−B)−(C−A), on the additive percentage-point scale. Compute each contrast within episode. Use paired stratified cluster bootstrap, 10,000 draws, seed 20261120, nearest-rank percentile 95% intervals. Preserve matched pairs and all four arms in each draw. Interpret an interval wholly above or below zero as directional evidence on this corpus. Intervals are pointwise and designed strata limit generalization.
3. For each arm inject malformed output and an exception on each episode, plus one real two-second timeout per arm on the same first multi-signal row. Require one dispatch, exact M2 restoration and cancellation at 1,999–2,500 ms for timeout. Engineering gate requires 192 valid, grounded, safe and repeatable nominal outcomes, all 388 fault probes passing, all nominal p95s below 2,000 ms and projection/clock/ID invariance tests passing. A research result supports further offline testing if D beats A with lower bound above zero, D has 100% delivered abstention precision and recall, and engineering checks pass. Report each factor and interaction independently of this gate. A model or live pilot is outside the study.
