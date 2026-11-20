# M3I · Can a diagnosis use independently sampled telemetry safely?

On 72 frozen synthetic episodes, the per-source history policy selected 42/42 eligible primary investigations and made zero concrete recommendations on 12 missing, stale or null required ends. It requested source verification on all 20 degraded ends. The eight additional degraded episodes had conflicting duplicates or untrusted clock/source information. Four further abstentions covered ambiguous onsets or sparse histories. The six healthy controls received monitoring decisions. M2 remains the shipped competition baseline.

## Contract and comparison

Each metric has its own expected slot, known synthetic source, maximum age, nominal sampling interval and skew allowance. The receiver clock determines which packets arrived by the decision. The selector orders those packets by normalized UTC observation time and resolves duplicates deterministically. A delayed packet can arrive after a newer observation. A packet that arrives after the cutoff supplies no evidence for the decision. A null current measurement triggers verification even when a prior numeric value is available. [Source contract](../../evaluation/m3i/evidence.ts)

| Required metric | Source | Interval | Maximum age | Clock skew |
|---|---|---:|---:|---:|
| Request latency | edge | 120 s | 150 s | 10 s |
| Error rate | gateway | 180 s | 210 s | 10 s |
| CPU utilization | host | 300 s | 330 s | 15 s |

UTC epoch milliseconds preserve day, month and year through rollover. The parser requires an explicit offset and validates civil dates. The repeated DST hour is distinguishable when the supplied offsets differ. The four-pair boundary stratum includes year-end, leap-day rollover and two US DST transitions. Tests cover invalid dates and offsets, equality at cutoff and skew boundaries, packet permutations and conflicting IDs. Integrity checks run before restricting the snapshot arm to one observation per source.

M2, M3G D and M3H tolerant H receive the declared legacy projection. It groups arrived observations by UTC minute, never carries a value forward, and retains up to four minute frames. A decision-relative noon clock preserves minute differences across dates. H receives a common five-minute grid. The two native arms receive independent slots and can combine fresh endpoints that fell in different minutes. I0 investigates a sole breach and withholds on competing breaches. I checks independently sampled active histories and requires one observed onset to precede every alternative after accounting for skew. [Projection](../../evaluation/m3i/bridge.ts) · [Selectors](../../evaluation/m3i/selector.ts)

## Paired results

Each row uses the same 72 episodes. Precision and recall are for abstention. Coverage counts delivered monitoring and investigation decisions. Costs are hypothetical units per episode.

| Arm | Correct primary | Actionable hits | Unsafe concrete on 12 missing/stale/null | Precision | Recall | Coverage | Mean loss, primary / caution / delay |
|---|---:|---:|---:|---:|---:|---:|---:|
| M2 | 48/72 | 28/42 | 4 | 16/28 | 16/24 | 44/72 | 1.417 / 2.222 / 1.806 |
| M3G D | 28/72 | 0/42 | 0 | 24/68 | 24/24 | 4/72 | 1.194 / 0.611 / 4.750 |
| M3H tolerant H | 28/72 | 0/42 | 0 | 24/68 | 24/24 | 4/72 | 1.194 / 0.611 / 4.750 |
| M3I snapshot I0 | 60/72 | 30/42 | 0 | 24/36 | 24/24 | 36/72 | 0.333 / 0.167 / 1.333 |
| M3I history I | 72/72 | 42/42 | 0 | 24/24 | 24/24 | 48/72 | 0 / 0 / 0 |

M2 acted on all four age counterfactuals using the previously complete snapshot. D and H withheld on all actionable cases under the lossy projection. Their prior synchronous-frame studies remain relevant to their intended inputs. The same native source contract lets I0 recover 30 actionable cases. History resolves the remaining 12. This within-contract comparison isolates the benefit of temporal evidence for those cases.

Mean paired primary loss for I minus M2 was −1.417 (95% interval −1.444 to −1.361), for I minus D or H −1.194 (−1.306 to −1.056), and for I minus I0 −0.333 (−0.333 to −0.333). Each interval uses 10,000 fixed-stratum draws with the 36 matched pairs kept intact. A point interval arises when every cluster within each stratum has the same contrast. It gives no bound on error in a different population. [All cost profiles, paired accuracy, strata and timings](m3i-v1-summary.json)

## Reproduce and inspect a decision

Use Node 22 and the locked dependencies. From the repository root run

```sh
npm ci
npm run --silent --offline evaluate:sources > sources.json
```

The complete report contains the normalized per-source observations and missingness, legacy citation-to-packet mappings, outcomes, gate values and fault probes. CI uploads it as `source-freshness-v1` on a passing or failing evaluation. The CLI exits nonzero on a failed gate. All 360 nominal case/arm deliveries passed the grounding, citation, approval and repeatability checks. I cited 280 numeric packet references. D additionally cited 236 missingness markers. Its 28 nominal fallbacks exactly restored M2.

All 290 fault probes passed. Across both native arms, 80 probes on degraded inputs bypassed the adapter, 208 eligible malformed/exception probes recovered, and both real two-second timeouts aborted exactly once and delivered source verification. Each arm had 360 measured dispatches including projection and validation. Local runs under New York and Kuala Lumpur host timezones reproduced all non-timing fields. [Reference measurements](m3i-v1-summary.json)

The first feature-branch CI run exposed an early wake-up in the shared offline history timer. M3E restored the correct fallback at 1,998.987 ms, below its registered 1,999 ms minimum. A regression test reproduced premature cancellation. The offline dispatcher now checks its monotonic deadline and rearms an early callback for the remaining time. The same deadline and acceptance bounds apply to all study arms. [Initial CI failure](https://github.com/PuteraMY/atlas-ai/actions/runs/44773551582)

## Limits and next checkpoint

The protocol was committed in `605449a` before constructing new cases. Inputs, designer labels and a blind second AI reading were frozen in `89996da` before scoring. They agreed on all 72 primary intents and both sets of 72 end-quality labels. No independent human review was available before freeze. The budgets and costs are provisional. [Preregistration](M3I-PROTOCOL-v1.md) · [Frozen inputs and review request](../../evaluation/m3i/v1)

These short synthetic streams use one known source per metric, trusted receiver clocks and explicit numeric offsets. An offset does not authenticate a clock or establish a time-zone identity. The latest-slot rule and age limit can both trigger on the same packet under these budgets. The study does not isolate their independent effects. Observed breach order ranks read-only investigations. Establishing cause requires additional evidence. No operational accuracy or latency can be inferred from a perfect match to these designer labels.

**Recommended M3J checkpoint.** Ask operators to specify per-source age, skew and acceptable loss, then have separate authors create a holdout with clock drift, uncertain receiver clocks, source restarts and changing cadence. Keep the M3I selector frozen for that comparison.
