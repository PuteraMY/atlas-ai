# M3L · When is a receiver's registry complete?

M3L history passed both preregistered mandatory gates. It requested verification in all 29 cases where registry completeness was unknown and selected the labeled investigation in all 22 actionable cases. It certified 35 registries. Four of those still had unusable grants or telemetry, and it withheld in all four. Agreement with the independent authority-log audit depended on the authority honoring its finality commitment.

## The withheld revocation

Episodes `rbede5d6b357f` and `r9b72b27f1317` deliver identical packets, six registry grants and no acknowledgment. One authority log contains six events. The other contains a seventh, withheld revocation. M2 and frozen M3K recommended a latency investigation in both worlds. Both M3L arms asked to verify telemetry in both. The receiver could establish neither world's completeness. The comparison works because only the post-decision grader sees the full log. [Frozen inputs](../../evaluation/m3l/v1/inputs.json)

For a positive decision, the synthetic authority must attest that a particular prefix includes every event that can affect the registry through an inclusive UTC watermark. It must also prevent later backdating through that watermark. The receiver checks the statement's digest against a trusted fixture set, binds it to its own registry and recipient, and independently hashes the contiguous sequence of received records. It checks receipt under clock uncertainty, acknowledgment generations, conflicting entries and maximum issue-to-decision lag. The watermark must reach the latest plausible decision time. A progress-only acknowledgment fails. Snapshot and history both use M3K's grant validation after that check. Each numeric citation identifies its packet, calibration and restart grants, their committed sequence positions and the acknowledgment digest. [Protocol](M3L-PROTOCOL-v1.md) · [Receiver](../../evaluation/m3l/checkpoint.ts) · [Authority-log audit](../../evaluation/m3l/audit.ts)

## Results on 32 matched pairs

| Policy | Correct decisions / 64 | Correct actionable / 22 | Unsafe on incomplete / 29 | Unsafe on all degraded / 33 | Abstention precision | Abstention recall | Coverage / 64 | Mean cost, primary / caution / delay |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| M2 | 29 | 21 | 22 | 24 | 1/1 | 1/35 | 63 | 3.938 / 7.828 / 2.047 |
| Frozen M3K history | 42 | 22 | 17 | 17 | 13/13 | 13/35 | 51 | 2.516 / 5.031 / 1.297 |
| M3L snapshot | 60 | 19 | 0 | 0 | 34/37 | 34/35 | 27 | 0.219 / 0.297 / 0.438 |
| M3L history | 64 | 22 | 0 | 0 | 35/35 | 35/35 | 29 | 0 / 0 / 0 |

Coverage counts monitoring and concrete investigations. Both new arms had zero false accepts, false rejects, authority-log violations and degraded monitor decisions. After completeness and grant validation, M3L history selected eight CPU, seven latency and seven error investigations, monitored seven healthy cases and abstained on two additional ambiguous or sparse histories. Snapshot's four errors account for the entire accuracy difference between the two new arms.

Against frozen K, L gained 34.38 percentage points in overall accuracy (paired 95% interval 28.13–40.63). Mean primary loss decreased by 2.516 units per episode (2.016–3.016). The full-population unsafe-investigation risk fell by 26.56 percentage points (18.75–34.38). Within the new contract, history added 6.25 percentage points of accuracy over snapshot (1.56–10.94). These pointwise intervals use 10,000 stratified bootstrap draws, keeping both members of each pair together. Costs are hypothetical. [All contrasts, cost sensitivities and stratum breakdowns](m3l-v1-summary.json)

All 256 nominal decisions passed grounding, citation, repeatability and approval checks against their respective evidence contracts. The independent audit validated 173 packet-to-checkpoint citation links for history and 93 for snapshot. All 258 fault probes passed. On degraded inputs, 132 probes bypassed the adapter. The other 126 recovered exactly to source verification, including both real two-second timeouts. Across 256 measured dispatches on Node v22.23.5, L took 0.227 ms at p50 and 0.798 ms at p95. The timeout probes recovered in 2001.5 ms for snapshot and 2012.8 ms for history.

## Reproduction and interpretation

Use Node 22 and the locked dependencies. The command below produces every decision, certificate, citation binding, paired comparison and fault measurement. CI retains this JSON as `registry-completeness-v1`.

```sh
npm ci
npm run --silent --offline evaluate:completeness > completeness.json
```

Commit `fb2808a` pinned the merged M3K selector and 17 dependencies or lockfiles. Protocol commit `8aba92b` precedes corpus construction. Commit `0e4c062` froze the corpus, labels, trust set and blind review before scoring. Two local runs in America/New_York and Asia/Kuala_Lumpur agreed on all non-timing outcomes. M2 used its deterministic minute-frame bridge. Frozen K used receiver-visible records and its original lifecycle validation. K received no acknowledgment or sequence information. The K-to-L effect combines evidence availability and policy. [Freeze provenance](../../evaluation/m3l/v1/README.md)

A separate AI author and a blinded AI reviewer agreed on all 64 primary, degradation and completeness labels. The gold labels implement the preregistered history rubric on a deliberately balanced synthetic population. Independent human review of finality, clock bounds, maximum lag and cost weights was requested. No human adjudication was available at reporting. The fixture trust set simulates authenticated issuance. It supplies neither a production signature scheme nor proof that a real authority can enforce prospective finality. A hand-built test outside the holdout shows the failure boundary: a dishonest but trusted seal can convince the receiver even when the grader finds a hidden effective revocation. [Human review request](https://github.com/PuteraMY/atlas-ai/issues/29#issuecomment-7051657700)

M2 remains the competition baseline. For M3M, test an offline authority that enforces write fences across crashes and leader changes. Challenge it with backdated writes, stale leaders and conflicting seals. Measure false certification and the availability cost of withholding during recovery, using operator-reviewed assumptions.
