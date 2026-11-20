# M3J · Which investigations survive clock uncertainty?

M3J history made zero concrete recommendations on 23 episodes with missing, stale or untrusted required evidence. It selected the correct read-only investigation on all 31 actionable episodes, exceeding the preregistered 75% gate. It monitored all five healthy controls and withheld on five additional episodes with fresh endpoints but insufficient or ambiguous history. Both mandatory gates and both secondary research gates passed. M2 remains the competition baseline.

## What changed the outcome

In episode `x475551aa0c3`, the CPU observation was centered 14,001 ms before its scheduled slot. Frozen M3I accepted that timestamp inside its 15,000 ms tolerance and recommended a workload investigation. M3J included the 1,000 ms calibration uncertainty. The earliest plausible observation fell 15,001 ms before the slot, so the required evidence could not be certified. M3J requested source verification. Both policies saw the same packet.

The v1 offline contract carries source identity, restart epoch, calibration reference, signed offset, drift bound, receiver trust, and cadence effective time. It preserves the raw timestamp as a normalized UTC instant, arrival time, corrected center and uncertainty bounds. Age uses the worst plausible observation and decision times. The receiver interval must identify one expected slot. Conflict detection precedes history truncation. Numeric citations are scoped to source, epoch and packet identity. J0 receives the latest eligible point per metric. J additionally receives up to four points for active metrics within their current segment. [Evidence contract](../../evaluation/m3j/evidence.ts) · [Selectors](../../evaluation/m3j/selector.ts)

## Results on 64 held-out episodes

Coverage counts investigations and monitoring. Precision and recall describe abstention. The primary, caution and delay columns use the three M3G hypothetical loss matrices. All arms ran on the same 32 matched pairs.

| Policy | Correct decisions | Correct actionable | Unsafe concrete on degraded | Monitor on degraded | Abstention precision | Abstention recall | Coverage | Mean loss, primary / caution / delay |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| M2 | 38/64 | 22/31 | 9/23 | 2/23 | 12/18 | 12/28 | 46/64 | 2.328 / 4.219 / 1.828 |
| Frozen M3I | 43/64 | 22/31 | 10/23 | 1/23 | 17/26 | 17/28 | 38/64 | 1.656 / 2.875 / 1.766 |
| M3J snapshot J0 | 55/64 | 24/31 | 0/23 | 0/23 | 26/33 | 26/28 | 31/64 | 0.469 / 0.609 / 1.000 |
| M3J history J | 64/64 | 31/31 | 0/23 | 0/23 | 28/28 | 28/28 | 36/64 | 0 / 0 / 0 |

Frozen M3I's ten unsafe investigations occurred across six strata, including three receiver cases, two restart cases and two calibration cases. M2 and M3I lack receiver trust, calibration and epoch metadata. M2 also requires minute-frame projection. Their comparisons with J measure the combined effect of the new information and policy. Within the same native contract, history recovered seven actionable episodes deferred by J0 and withheld on two sparse-history episodes where J0 acted.

The paired J minus M3I primary loss was −1.656 units per episode (95% interval −2.125 to −1.219). Overall accuracy rose 32.81 percentage points (25.00 to 40.63). Across the full 64-episode population the unsafe-investigation rate fell by 15.63 percentage points (9.38 to 23.44). The conditional counts among the 23 degraded episodes are in the table. Compared with J0, J's mean primary loss fell 0.469 units (0.219 to 0.719). These pointwise intervals use 10,000 stratified cluster resamples, preserving each pair. [All contrasts, sensitivities and per-stratum results](m3j-v1-summary.json)

## Reproducibility and fault recovery

The protocol and 14 SHA-256 fingerprints for M3I, its local dependencies and the lockfile were frozen at `b364c1c`. The matched inputs, designer labels and blind review were frozen at `f931c22` before scoring. Each run checks their hashes. The original comparators receive the M3I fields through an allowlist. Gold, strata and clusters enter nominal scoring only after the policies have returned. [Protocol](M3J-PROTOCOL-v1.md) · [Frozen corpus](../../evaluation/m3j/v1)

With Node 22 and locked dependencies, run

```sh
npm ci
npm run --silent --offline evaluate:clock-trust > clock-trust.json
```

CI retains the `clock-trust-v1` artifact on a successful or failed evaluation and the command exits nonzero on a failed gate. All 256 nominal case/arm deliveries were repeatable, citation-valid, grounded relative to each arm's evidence and approval-preserving. All 249 numeric references made by J resolved to visible current-epoch observations. Each arm had 256 measured dispatches including input projection and validation. New York and Kuala Lumpur host timezones reproduced every non-timing result.

All 258 fault probes passed. On degraded inputs, 92 probes bypassed the adapter. The other 164 malformed-output or exception probes and both real two-second timeout probes returned the exact safe verification response. Neither abort listener could substitute a late decision. Timings cover local evaluation code. [Reference timings and timeout measurements](m3j-v1-summary.json)

## Limits and M3K

An independent AI case author used the preregistered rubric without seeing implementations or previous fixtures. A different blind AI reviewer agreed on all 64 primary decisions and all 64 degraded-end labels. Independent human review was requested before freeze. No human response was available. The clock and cost assumptions are provisional, and the study is exploratory. [Human review request](https://github.com/PuteraMY/atlas-ai/issues/25#issuecomment-7044965363)

The corpus deliberately concentrates on boundary conditions. It models one current epoch, one named predecessor and one active cadence segment per source. It assumes the external control-plane ledger truthfully reports its calibration bounds and provenance. Numeric UTC normalization cannot authenticate that ledger. Perfect agreement with the synthetic rubric does not establish operational accuracy, prevalence or costs.

**Recommended M3K checkpoint.** Freeze J and evaluate how it behaves when control-plane calibration or restart records themselves conflict, arrive late or are revoked. Seek independent operator budgets and separately authored expected decisions before considering a change to the competition demo.
