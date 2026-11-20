# M3C offline diagnostic evaluation

**Decision: retain the deterministic baseline.** On four synthetic scenarios it returned the primary investigation in four cases. The scripted selector and its fallback returned it in three. This experiment measures the integration contract and a particular selection policy. It provides no evidence that live inference improves the experience.

## Reproduce

Use Node 22 and install the pinned dependencies with `npm ci`. From the repository root:

```sh
npm run --silent --offline evaluate:provider > evaluation.json
```

The CLI writes JSON, exits nonzero on a failed offline reliability check, and reports the usefulness comparison separately. It imports the same `assess` function used by the Node handler. Both arms use the same request and regenerate the fixture independently. The runner has no model client, HTTP dependency, credential lookup or production entry point. CI runs it with real timers. The unit suite also exercises the deadline path with virtual time.

## Protocol and acceptance thresholds

- **Treatment.** The control uses the shipped disabled-provider path. The injected adapter takes the first observation meeting its metric threshold in the supplied snapshot order and cites its ID. With no eligible observation it returns null. The current contract handles this as invalid output and restores the control finding. The selector receives the evidence and cancellation signal only.
- **Citations and grounding.** All eight nominal scenario/arm results must pass. Resolve citations against the scenario's latest sample, checking identity, source, timestamp, metric, unit, value and unique references. Require the labeled primary metric to support the reported severity, and every selected investigation to cite the corresponding metric at or above its threshold. A healthy result must cite the complete below-threshold snapshot. Verify the shipped wire contract, approval requirement and repeatability.
- **Relevance.** Score the actual English next step once per scenario and arm. The independent labels are continued monitoring, request traces, application logs/failed requests and workload changes for healthy, latency, errors and saturation respectively. An accepted selection must also match the primary metric. A correct fallback counts toward delivered usefulness. Report accepted selections separately. Evidence of improvement requires strictly more primary hits than the control. With four baseline hits this corpus has a ceiling.
- **Fault recovery.** For each scenario, submit malformed output, an unknown check, an invented citation, an extra field, a mismatched metric and a below-threshold citation. Also inject a thrown provider error and a never-settling adapter. Require 24/24 invalid rejections and 32/32 exact restorations of the baseline response apart from the specified reason. Require exactly one call per fault and cancellation on all four timeouts.
- **Latency.** Use five warm-ups per arm, then 40 sequential pairs per scenario, alternating which arm runs first. Measure elapsed time around `assess` with the monotonic clock, excluding grading and JSON output. Compute nearest-rank p50 and p95. Require each nominal p95 below 2,000 ms and each timeout in 1,999–2,500 ms, allowing for timer precision and scheduler delay. The four slow faults run separately from nominal measurements. Timing varies across machines and runs.
- **Coverage.** All four existing scenarios must run in both arms with stable responses across the measured pairs. The healthy injected arm must fall back and the three incident arms must accept a validated selection. Repeated timings are measurements on the same fixtures, not independent examples of diagnostic quality.

## Reference run

Linux, Node v22.23.5. Times below are milliseconds, rounded for display. The [machine-readable run](m3c-reference.json) includes citation IDs, fixture values, selected check, exact next steps, per-fault reasons, timing and all gate results.

| Scenario | Baseline investigation | Delivered by injected arm | Primary hit, baseline / injected | Baseline p50 / p95 | Injected p50 / p95 | Timeout |
|---|---|---|---|---:|---:|---:|
| Healthy | Monitor | Monitor via fallback | Yes / Yes | 0.020 / 0.031 | 0.041 / 0.111 | 2000.16 |
| Latency | Inspect traces | Compare traces | Yes / Yes | 0.003 / 0.006 | 0.016 / 0.103 | 2000.14 |
| Errors | Inspect logs and dependencies | Inspect failed requests | Yes / Yes | 0.005 / 0.006 | 0.020 / 0.042 | 2000.62 |
| Saturation | Check workload changes | Compare traces | Yes / No | 0.003 / 0.004 | 0.016 / 0.022 | 2000.43 |

All eight nominal results had valid citations and grounding. All 24 invalid outputs were rejected and all 32 faults restored the control, including four provider errors and four deadlines. Accepted selections matched the primary incident in 2/3 cases. The saturation fixture explains the difference: latency reached 481 ms against 450 ms, while CPU reached 99% against 85%. The trace check is supported by the latency evidence. The M2 rule gives CPU saturation priority, and workload investigation is the primary objective.

The timing covers local JavaScript and the injected adapter. Network, model latency, token use, pricing and human task completion were unmeasured. The fixed English rubric and four known fixtures limit generalization. See the [provider enablement, privacy, cost and hosting requirements](ENABLEMENT.md).
