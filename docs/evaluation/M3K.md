# M3K · When can a diagnostic decision rely on a calibration?

M3K history abstained on all 29 episodes with degraded required evidence and selected the labeled read-only investigation in all 25 actionable episodes. It also monitored eight healthy controls and abstained twice on trusted telemetry with ambiguous or insufficient history. Both mandatory gates passed, as did the secondary gates for degraded monitoring and abstention recall. This is an exploratory result on a synthetic, deliberately balanced holdout.

## One decision changes after receipt

Two episodes share every packet and control record. At 20:03:20 UTC on 5 February 2026, K recommended comparing latency traces. At 20:03:25 the receiver obtained a revocation of the edge calibration. At the 20:03:30 decision K abstained and requested telemetry verification. The revocation had an effective time of 19:06:20. Its later arrival explains why the earlier decision could use the calibration. Frozen J recommended comparing traces at both times. Replay IDs are `p23c94e875e5a` and `p682e991260d9`. [Frozen inputs](../../evaluation/m3k/v1/inputs.json)

## Evidence and comparators

The v1 contract gives each control record a source, scoped ID, kind, authority, custody assertion, parent and separate observation, issue, arrival and effective times. At replay cutoff T with receiver uncertainty R, arrival is certain when A + 2R ≤ T. The resolver rejects an uncertain arrival, checks the visible envelope and considers definitely effective changes. Every applicable record must belong to one consistent chain. Only an explicit successor grant can restore a revoked stream. A restart must identify its predecessor when both epochs are recorded. Packet conflicts are checked across the current epoch before numeric history is clipped to the active calibration and cadence segment. The evidence view identifies its schema and exposes both control chains. Each citation binds a source/epoch-scoped packet ID to the two source/kind-scoped grant IDs. [Preregistered protocol](M3K-PROTOCOL-v1.md) · [Control resolver](../../evaluation/m3k/registry.ts) · [Numeric and provenance grading](../../evaluation/m3k/measure.ts)

M2 uses its shipped deterministic assessment on the established minute-frame projection. Frozen J receives the latest definitely available and effective grant for each source/kind on its original ledger interface. This projection discards lifecycle, authority and custody. An incomplete selected grant or conflicting top-key payload invalidates that ledger. These comparisons measure the combined effect of information access and policy. The two M3K arms share identical provenance and validation. Snapshot uses the latest readings. History additionally uses up to four eligible observations on active streams.

## Paired results

| Policy | Correct decisions / 64 | Correct investigations / 25 | Unsafe / 29 degraded | Monitored / 29 degraded | Abstention precision | Abstention recall | Coverage / 64 | Mean loss, primary / caution / delay |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| M2 | 32 | 19 | 16 | 6 | 7/14 | 7/31 | 50 | 2.969 / 5.625 / 2.172 |
| Frozen M3J | 47 | 23 | 11 | 3 | 16/17 | 16/31 | 47 | 1.828 / 3.563 / 1.063 |
| M3K snapshot | 60 | 22 | 0 | 0 | 30/33 | 30/31 | 31 | 0.219 / 0.297 / 0.438 |
| M3K history | 64 | 25 | 0 | 0 | 31/31 | 31/31 | 33 | 0 / 0 / 0 |

Coverage includes investigations and monitoring. Under the primary cost assumptions, K reduced mean loss relative to frozen J by 1.828 units per episode (paired 95% interval 1.281–2.359). Accuracy increased by 26.56 percentage points (18.75–32.81). Across all 64 episodes, the unsafe-investigation rate decreased by 17.19 percentage points (10.94–23.44). Conditional unsafe counts appear in the table. The snapshot also passed both mandatory gates. History added four correct decisions in the eligible-history stratum, a 6.25 percentage point accuracy gain (1.56–10.94). The intervals use 10,000 draws of matched pairs within the eight design strata. [All contrasts, cost profiles and stratum results](m3k-v1-summary.json)

All 256 nominal decisions passed citation, grounding, repeatability and approval checks against each arm's visible evidence. K linked all 189 numeric citations to their applicable grants. Snapshot linked 105. Across both native arms, 116 degraded-input probes bypassed the adapter. Another 142 probes fell back exactly to source verification, including two real deadline expirations with a late adapter settlement. All 258 probes passed. Across 256 dispatches on Node v22.23.5, K took 0.355 ms at p50 and 0.647 ms at p95. The timeout probes recovered in 2018.9 ms (snapshot) and 2005.1 ms (history). [Reference measurements](m3k-v1-summary.json)

## Reproduction and limits

Use Node 22, install the locked dependencies with `npm ci`, and run the following from the repository root.

```sh
npm run --silent --offline evaluate:provenance > provenance.json
```

The runner verifies the merged M3J selector and 15 dependency/lockfile fingerprints, then checks the input, label and blind-review digests before scoring. Baseline pin `79379c3`, preregistration `87cc9a0` and holdout freeze `c7619eb` precede the scored implementation. CI uploads the full per-episode evidence, decisions and fault measurements in the `calibration-provenance-v1` artifact. Replays under America/New_York and Asia/Kuala_Lumpur produced identical non-timing fields. Latency includes dispatch, projection and evidence checks in memory. It excludes file I/O, grading, networking and live inference.

An independent AI author constructed 32 matched pairs. A second, blinded AI reviewer agreed on all 64 primary and degraded labels. The preregistered history policy defines the reference labels. Agreement shows consistency with that policy and cannot validate real incident causes or establish a field failure rate. No independent human response was available at freeze. The source bounds, 24-hour calibration lifetime and cost assumptions are provisional. The synthetic authority and custody fields are fixture assertions. A receiver cannot infer that an unseen revocation exists from an otherwise coherent prefix of the registry. M3L should evaluate per-source completeness checkpoints and withheld events under independently reviewed operator assumptions. [Corpus and label provenance](../../evaluation/m3k/v1/README.md) · [Human review request](https://github.com/PuteraMY/atlas-ai/issues/27#issuecomment-7051029124)
