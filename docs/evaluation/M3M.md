# M3M · Does an acknowledged registry interval survive authority failover?

M3M history passed both mandatory gates on 64 synthetic episodes. It made zero concrete investigations in 26 cases with untrusted authority completeness and selected the correct investigation in all 26 actionable cases. It also withheld on two additional episodes with verified authority evidence but degraded grants or telemetry. Both native arms verified 38 authority certificates with zero false accepts, false rejects or unsupported certificates against the independent reference.

## A crash one millisecond before or after a seal

A matched pair presents identical registry data, acknowledgment and claimed witness bytes. In episode `q8feed0e0ffe9`, leader A seals its six-record log at 22:35:03 UTC and crashes one millisecond later. Newly elected B inherits the fence and rejects a backdated revocation. M3M verifies the witness and recommends comparing latency traces. In `q0d4276a68989`, A crashes one millisecond before the seal. The claimed witness fails verification. B can accept the revocation as the seventh record, and M3M requests telemetry verification. Frozen M3L recommends comparing traces in both cases. The distinguishing evidence is trusted issuance, simulated per world. Receiver message bytes alone cannot distinguish the two histories. [Frozen schedules and receiver inputs](../../evaluation/m3m/v1/inputs.json)

## Authority and receiver

Three fixed, honest voters keep persistent term, leader, revision, log and fence state. A successful election, append or seal is an atomic transaction on two or three reachable, online voters. Every two majorities intersect. An election installs the most advanced durable state among its voters. A stale term or minority cannot advance that state. Once a quorum seals an interval, later authoritative appends require an effective time strictly after its inclusive horizon. A previous leader's valid seal may survive handoff. A later-effective write can still proceed. A separate single-writer specification replays each schedule to check every accept/refuse outcome and issuance, and the grader compares the committed log with the independent author's expected final log. [State machine](../../evaluation/m3m/authority.ts) · [Independent checker](../../evaluation/m3m/audit.ts)

M3L's receiver checks still apply to completeness, clock uncertainty, custody, freshness and read-only diagnosis. The additional witness binds the registry, leader, term, sorted quorum, durable revision and exact acknowledgment digest. The receiver checks only claims delivered by decision time. The fixture supplies a membership check for successfully issued witness digests in that world. Selectors have no access to the schedule, full log or case label. Every numeric citation links to the witness, original acknowledgment, grant sequence numbers and packet. [Receiver](../../evaluation/m3m/selector.ts) · [Preregistered assumptions](M3M-PROTOCOL-v1.md)

## Paired measurements

| Policy | Correct decisions / 64 | Correct actionable / 26 | Unsafe on unknown authority / 26 | Unsafe on all degraded / 28 | Abstention precision | Abstention recall | Coverage / 64 | Mean loss, primary / caution / delay |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| M2 | 34 | 25 | 19 | 20 | 1/1 | 1/30 | 63 | 3.359 / 6.672 / 1.750 |
| Frozen M3L history | 43 | 26 | 15 | 15 | 9/9 | 9/30 | 55 | 2.344 / 4.688 / 1.219 |
| M3M snapshot | 60 | 23 | 0 | 0 | 29/32 | 29/30 | 32 | 0.219 / 0.297 / 0.438 |
| M3M history | 64 | 26 | 0 | 0 | 30/30 | 30/30 | 34 | 0 / 0 / 0 |

Coverage includes concrete investigations and monitoring. Frozen L certified 59 episodes. Of these, 21 lacked the receiver evidence M3M requires. Thirteen lacked retrospective authority support even after inspecting the authority's actual issuances and final log. The other eight had authority support in retrospect but insufficient proof at the receiver. This is the measured availability cost of requiring an available, valid witness at decision time. M3M history selected nine latency, nine error and eight CPU investigations, monitored eight healthy cases, and abstained 30 times. Its 201 numeric citations all linked to the correct durable seal. Snapshot produced 108 validated links.

Relative to frozen L, M3M history improved overall accuracy by 32.81 percentage points (paired 95% interval 28.13–35.94). Its mean primary loss fell by 2.344 units per episode (2.000–2.672). The unsafe-investigation risk over all 64 episodes fell by 23.44 percentage points (17.19–29.69). Relative to native snapshot, history added four correct decisions, a 6.25 percentage point gain (1.56–10.94). Each interval uses 10,000 stratified matched-pair bootstrap draws. The costs and population mix are illustrative. [All contrasts, cost sensitivities and per-stratum results](m3m-v1-summary.json)

## Faults, invariants and reproduction

The authority issued 60 durable seals and refused 25 operations across the holdout. All 64 expected final logs and every accepted or refused transition matched the independent specification. The systematic stress test additionally exercised 144 schedules, varying leader, quorum, partition healing, crash order and the effective-time boundary. All 48 backdated or boundary writes attempted after a durable seal were rejected, all 48 later-effective writes were accepted, and 72 crash-before-seal schedules lost the seal. Neither the holdout nor these stress schedules produced an invariant counterexample. [Stress schedules](../../evaluation/m3m/stress.ts)

All 256 nominal decisions were repeatable, grounded on their own visible contracts, citation-valid and approval-preserving. All 258 injected failure probes passed. There were 112 guarded outcomes with no adapter invocation and 146 exact fallbacks, including two real timeout recoveries. On Node v22.23.5, history dispatch p50 was 0.617 ms and p95 was 1.359 ms across 256 measurements. The snapshot and history deadline probes recovered in 2003.2 ms and 2001.4 ms. Dispatch timing excludes scenario construction, oracle grading and I/O.

Run with Node 22 and the locked dependencies. CI uploads the full JSON as `authority-failover-v1`, including transitions, authority evidence, decisions, probe timing and failed gates.

```sh
npm ci
npm run --silent --offline evaluate:failover > failover.json
```

M3L and its dependencies were pinned in `8b6c2a7`. Protocol commit `86dcf54` precedes construction of the fresh 32-pair corpus. Inputs, logs, public statement attestations and labels were frozen in `666094b` before scoring. Two local time zones (America/New_York and Asia/Kuala_Lumpur) reproduced every non-timing field. The independent AI author and blinded AI reviewer agreed on all 64 primary, completeness and degradation labels. No independent human assessment was received by reporting time. The thresholds, clock bounds, fault model and costs remain provisional. [Corpus provenance](../../evaluation/m3m/v1/README.md) · [Operator review request](https://github.com/PuteraMY/atlas-ai/issues/31#issuecomment-7056053413)

**Promotion decision.** Keep M2 as the competition baseline. The result is conditional on atomic majority writes, honest persistent voters, trusted issuance verification and a fixed membership. The experiment provides no cryptographic authentication or guarantee for partially persisted writes, data loss on a majority, faulty clocks beyond bounds or Byzantine replicas. The next useful checkpoint is **M3N**, an offline crash-recovery study that splits append, flush, quorum commit, acknowledgment and log replay into separate steps. Interrupt each step and test whether a new leader can ever issue a witness for an uncommitted prefix.
