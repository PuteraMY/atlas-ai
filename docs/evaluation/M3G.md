# M3G · Decision cost with degraded telemetry

**Retain M2 as the competition baseline. The history-aware arm reduced mean decision loss but failed the preregistered safety gate.** When the scheduled terminal frame never arrived, it recommended investigation on six episodes and continued monitoring on two. All eight decisions cited real observations from an earlier frame. The existing selector contract has no scheduled end time with which to detect the omission. M2 made the same eight unsafe decisions on this stratum.

## Study and reproduction

The decision rubric, three cost matrices, sampling plan, comparisons and gates were committed in `bcbba12` before corpus construction. Inputs, designer labels and an independent blind AI review were frozen in `a88700b` before scoring. There were 64 distinct synthetic relative trajectories in eight equally weighted strata, with randomized replay clocks and opaque identifiers. The reviewer agreed on all 64 primary intents and all 40 abstention reasons. Independent human judgments were unavailable. [Protocol and cost matrices](M3G-PROTOCOL-v1.md) · [Corpus and adjudication](../../evaluation/m3g/v1)

With Node 22 and the locked dependencies installed, run

```sh
npm ci
npm run --silent --offline evaluate:cost > decision-cost.json
```

The JSON includes each scheduled and last observed time, delivered intent, explicit decision or fallback, cited IDs, freshness, cost category, and all fault probes. Two consecutive runs reproduced all outcomes and uncertainty estimates apart from timings. An engineering failure sets a nonzero process exit code. Read the separate research gate for the promotion decision. CI retains the full JSON as the `decision-cost-v1` artifact. [Reference measurements, per-stratum loss and paired intervals](m3g-v1-summary.json)

## Decision cost and accuracy

Each loss column is the mean of 64 delivered decisions in hypothetical cost units. A/B use forced selection on complete snapshots/histories. C/D permit explicit abstention. For all four M3F arms an incomplete terminal tuple invokes the existing exception fallback. That outcome is scored according to the M2 instruction actually delivered.

| Arm | Correct primary | Actionable primary hits | Abstention precision | Abstention recall | Incorrect concrete | Primary loss | Caution-sensitive | Delay-sensitive |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Shipped M2 rules | 24/64 | 8/16 | 8/8 | 8/40 | 38 | 4.406 | 8.438 | 2.344 |
| A · Snapshot, forced | 24/64 | 8/16 | 8/8 | 8/40 | 38 | 4.406 | 8.438 | 2.344 |
| B · History, forced | 29/64 | 13/16 | 8/8 | 8/40 | 33 | 4.094 | 8.047 | 2.109 |
| C · Snapshot + abstention | 43/64 | 3/16 | 32/45 | 32/40 | 6 | 1.313 | 2.016 | 2.094 |
| D · History + abstention | 48/64 | 8/16 | 32/40 | 32/40 | 6 | **1.156** | **1.938** | **1.469** |

D incurred 74 primary cost units in total, compared with 282 for M2. The paired D−M2 mean loss difference was **−3.250** units per episode (pointwise 95% interval **−3.438 to −3.063**). It remained negative under the caution-sensitive matrix (−6.500, interval −6.734 to −6.266) and delay-sensitive matrix (−0.875, interval −1.016 to −0.734). D's primary advantage over C was smaller (−0.156, interval −0.625 to +0.344). D gained 37.5 percentage points of overall primary accuracy versus M2, with 29 wins, five losses and 30 ties (interval +32.81 to +42.19 points). All contrasts use 10,000 stratified bootstrap draws with reversal pairs kept together.

## Where the history arm failed

- **Partial terminal frame.** In all eight cases D's selector rejected the incomplete input. The dispatch recorded `provider-error` and restored the exact M2 missing-data response. The user received a request to verify the source, with empty evidence. No model was called. These were eight correct delivered abstentions and zero explicit selector abstentions.
- **Absent terminal frame.** D made six concrete investigations and two monitoring decisions, all using only stale evidence. For example, the timeout-probe episode `9d471ca7b181dffb` has a complete final available tuple but the scheduled end is five minutes later. The evaluator has the schedule; the frozen policies receive only arrived samples.
- **Jitter and crossing order.** D correctly chose the primary check in all eight regular ordered incidents. It abstained on all eight jitter cases that were actionable under the preregistered 1–6 minute spacing tolerance. Its actionable recall was 50%, below the required 75%. It withheld on all eight near-simultaneous incidents but cited insufficient evidence from irregular cadence. The rubric attributes those decisions to ambiguity between onsets one minute apart.
- **Freshness and grounding.** All 320 outputs passed the citation and grounding checks against visible readings and retained human approval. Each arm had 48 results citing the scheduled endpoint, eight citing earlier evidence only and eight with no citations on missing-data verification. A recorded null can support a missingness finding. It supplies no numeric evidence for a breach.

D passed the lower-loss and partial-end criteria. It failed the absent-end safety and actionable-recall criteria. The lower average loss therefore does not warrant changing the demo or promoting this selector.

## Reliability, limits and M3H

All 516 injected faults passed across the four M3F arms, including 256 malformed outputs, 256 exceptions and four real two-second deadlines. Each deadline cancelled one dispatch and returned the exact serialized M2 result. Reference deadlines ranged from 2,000.50 to 2,002.49 ms. Faults are outside the nominal outcome denominator. Reference local p50/p95 was 0.002/0.015 ms for M2 and 0.024/0.118 ms for D, over 320 measured dispatches per arm. These measurements cover local code and validation.

The prior four offline studies passed their engineering checks. The built demo passed seven Chromium tests, including keyboard, mobile, bilingual, reduced-motion and network-recovery flows. Supplemental axe checks found zero automated violations in the four tested English/Bahasa Melayu success and offline-failure states. The build was byte-identical to the retained baseline. The locked dependency audit reported zero known advisories.

The cost weights express design assumptions. They have no calibration to time, money or human investigative outcomes. The balanced strata are a stress distribution and the bootstrap intervals hold that distribution fixed. Neither the designer labels nor blind AI review establish operational safety. No real telemetry or model was evaluated.

**M3H recommendation.** Test an offline freshness-aware contract containing the target decision time, expected cadence and data age. Give stale or missing terminal data an explicit abstention reason, and evaluate a bounded jitter tolerance. Before freezing new cases, ask independent human adjudicators to set acceptable waits, missed-investigation costs and false-reassurance limits. Require zero unsafe absent-end decisions and adequate actionable recall before considering a product change.
