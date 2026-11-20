# M3F · What changed the first investigation?

**Both factors helped, and their combination helped more than adding their separate gains from the snapshot baseline.** On 48 synthetic episodes the snapshot arm with forced selection matched 23 primary decisions. Adding history alone raised this to 32. Allowing abstention alone raised it to 28. Combining both reached 48. Keep M2 in the competition demo.

## Study and reproduction

The protocol was committed in `9cd7b7b` before constructing the episodes. Raw inputs, designer labels and the second review were frozen in `a4dd77d` before scoring. Four arms share one selector, validation boundary and M2 fault recovery. A/C physically receive one frame, B/D four. Only C/D can deliver an explicit abstention. All nominal terminal snapshots are complete. On these episodes A reproduces M2's primary intent and D reproduces the M3E decision. [Protocol](M3F-PROTOCOL-v1.md) · [Frozen corpus and generator](../../evaluation/m3f/v1)

With Node 22 and locked dependencies installed, reproduce the full report with

```sh
npm ci
npm run --silent --offline evaluate:factorial > factorial.json
```

The report includes all 192 cells, citations, reasons, timings, rates, contrasts, clock/identifier checks and fault probes. A failed engineering gate makes the command exit nonzero. CI retains the complete JSON as the `factorial-v1` artifact of each successful application workflow. The reference measurements below came from the local Node v22.23.5 run. Timings vary with the host.

## Delivered outcomes

| Measure | A · Snapshot | B · History | C · Snapshot + abstain | D · History + abstain |
|---|---:|---:|---:|---:|
| Primary accuracy | 23/48 | 32/48 | 28/48 | 48/48 |
| Healthy/recovered | 8/8 | 8/8 | 8/8 | 8/8 |
| Single active signal | 8/8 | 8/8 | 8/8 | 8/8 |
| Ordered multi-signal | 7/16 | 16/16 | 0/16 | 16/16 |
| Ambiguous tie | 0/8 | 0/8 | 8/8 | 8/8 |
| Insufficient history | 0/8 | 0/8 | 4/8 | 8/8 |
| Abstention precision | Undefined (0/0) | Undefined (0/0) | 12/28 | 16/16 |
| Abstention recall | 0/16 | 0/16 | 12/16 | 16/16 |
| Incorrect concrete investigations | 25/48 | 16/48 | 4/48 | 0/48 |
| Concrete investigations on required abstentions | 16/16 | 16/16 | 4/16 | 0/16 |
| Citation-valid / grounded responses | 48 / 48 | 48 / 48 | 48 / 48 | 48 / 48 |
| Verified references | 144 | 504 | 144 | 504 |
| Local p50 / p95 (ms) | 0.018 / 0.064 | 0.026 / 0.082 | 0.017 / 0.058 | 0.026 / 0.095 |

C abstained unnecessarily on all 16 ordered multi-signal episodes. It also correctly withheld a check on four insufficient histories whose snapshots had competing breaches, but gave ambiguity as its reason. Its reason agreed on 8 of its 12 true abstentions. D agreed on all 16 reasons. A supported CPU or latency check can still be the wrong first investigation under the chronology rubric.

## Paired accuracy effects

| Contrast | Gain (percentage points) | Pointwise 95% interval |
|---|---:|---:|
| History with forced selection, B−A | +18.75 | +16.67 to +22.92 |
| History with abstention, D−C | +41.67 | +35.42 to +47.92 |
| Abstention with snapshot, C−A | +10.42 | +4.17 to +16.67 |
| Abstention with history, D−B | +33.33 | +33.33 to +33.33 |
| Combined, D−A | +52.08 | +50.00 to +56.25 |
| History, averaged over abstention settings | +30.21 | +27.08 to +33.33 |
| Abstention, averaged over input settings | +21.88 | +18.75 to +25.00 |
| Interaction, (D−B)−(C−A) | **+22.92** | **+16.67 to +29.17** |

Each of 10,000 seeded bootstrap draws preserves matched episode pairs, all four arm scores and stratum sizes. D−B is constant under this sampling scheme because D gains every ambiguous and insufficient episode and ties B on all other strata. The main effects average across settings. Adding the interaction to those averages would double count it.

On the CPU/latency reversal pairs, the snapshot has the same readings at the same replay time in both episodes. The history reveals which currently active run began first. B can choose that check on both episodes, but must also choose a check on genuine ties. D uses history for two purposes: choosing when precedence is observable and abstaining when it is not.

## Reliability and limits

All 388 injected faults restored the complete M2 assessment after one dispatch. These comprised 192 invalid responses, 192 exceptions and four real deadlines on the same multi-signal episode. The local deadlines cancelled in 1,999.54–2,003.81 ms. Each arm contributed 192 measured nominal latencies across four rotating rounds. Clock-shifting and renaming preserved decisions across all 192 cells. The prior three evaluation suites, Chromium demo and production build remain application CI checks.

A fresh AI reviewer saw only the protocol and raw inputs. It independently agreed on 48/48 primary labels and 16/16 abstention reasons. Human adjudication was unavailable. Randomized clocks and opaque identifiers reduce incidental shortcuts. Two single-CPU rows differ only in absolute clock and ID, leaving 47 distinct relative trajectories. They were retained as preregistered and have zero paired differences. The rubric encodes observed onset priority and intentionally safe abstention. It cannot establish true causation, operational utility or model performance. The designed case mix, complete terminal snapshots and pointwise intervals limit generalization.

**M3G recommendation.** Freeze a new offline set with independently authored, human-adjudicated incidents, irregular cadence and partially missing terminal data. Record acceptable alternative investigations, reason agreement and the cost of an unnecessary check versus a missed investigation. Keep M2 serving the demo and live inference disabled.
