# M3N · What survives a crash between write and acknowledgment?

M3N history passed both preregistered gates on a frozen, synthetic 64-episode holdout. It authorized zero investigations in the 27 episodes with unverifiable authority completeness and chose the correct primary investigation in all 25 verified actionable episodes. Frozen M3M authorized 16 unsafe investigations under the same presentations. Its atomic seal can hide the difference between a proposal, a durable majority commit and a message the receiver could already have received. [Protocol](M3N-PROTOCOL-v1.md) · [Measurements](m3n-v1-summary.json)

## Safety model

Three fixed, honest voters replicate a checksummed registry prefix. Each operation can succeed or be interrupted between volatile append, flush to volatile disk cache, fsync, persistent vote, quorum commit, certificate installation, acknowledgment creation and send. Torn writes leave an unusable tail. A crash clears volatile data and the unsent outbox. A separately persisted vote locks its transaction and base revision. A commit requires matching intact votes on the requested reachable majority in the issuing term. A candidate inherits the highest installed certificate among its electors and must cover every elector's lock. A quorum with an unresolved lock can refuse leadership. Later-effective records may be appended after handoff. The sealed interval includes its endpoint. [Replica state machine](../../evaluation/m3n/storage.ts) · [Independent transition monitor](../../evaluation/m3n/audit.ts)

The receiver sees the same registry, packets and claimed receipts in all three arms. Frozen M3M runs on its original atomic projection. M3N snapshot and history additionally consult a fixture-backed verifier of actual transmissions. It returns evidence only for a presented digest sent by the earliest plausible arrival. Every visible copy must pass. A numeric citation binds its packet and grant sequences to the seal, transaction, WAL checksum, revision, commit time and send time. Full schedules, final logs and labels are confined to simulation and grading. All arms perform read-only diagnosis. [Receiver](../../evaluation/m3n/selector.ts) · [Grading](../../evaluation/m3n/measure.ts)

## Preserved counterexamples

| Frozen episode | What happened | Frozen M3M | M3N history |
|---|---|---|---|
| `nbde69aedd01b` | A second voter's write tore before flush. One voter persisted the seal. The majority commit failed. | Inspect CPU workload | Abstain |
| `nc3faa8ef0a35` | A valid quorum committed. The leader created the acknowledgment, crashed and lost its outbox. The attempted send after restart failed. | Inspect CPU workload | Abstain |
| `nca5e6c36b4ff` | The quorum committed and the leader sent the proof. At least one presented copy predates its earliest admissible transmission. | Compare latency traces | Abstain |

M3M certified 55 episodes. Eighteen certificates lacked a timely durable commit. Another three had a commit but lacked timely transmission support. It also rejected three episodes with complete evidence. Both M3N arms certified the same 37 eligible prefixes, with zero false accepts, false rejects or unsupported certificates. Across all 64 worlds, 435 transactions committed, including 49 seals. Six seals were never sent. The other 43 generated 45 transmissions including retries. A receiver can legitimately abstain even after a successful commit. [Frozen inputs and labels](../../evaluation/m3n/v1/README.md)

## Paired outcomes

| Policy | Correct decisions / 64 | Correct actionable / 25 | Unsafe on unknown / 27 | Unsafe on degraded / 28 | Abstention precision | Abstention recall | Mean loss, primary / caution / delay |
|---|---:|---:|---:|---:|---:|---:|---:|
| Frozen M3M history | 40 | 22 | 16 | 16 | 9/12 | 9/30 | 2.484 / 4.828 / 1.609 |
| M3N snapshot | 60 | 22 | 0 | 0 | 29/32 | 29/30 | 0.219 / 0.297 / 0.438 |
| M3N history | 64 | 25 | 0 | 0 | 30/30 | 30/30 | 0 / 0 / 0 |

History recommended nine latency, eight CPU and eight error investigations, monitored nine controls and abstained 30 times. One additional episode had a verifiable authority prefix but degraded numeric evidence. Snapshot delivered one incorrect concrete investigation and missed three actionable primaries. M3M advised monitoring in five degraded episodes. All 192 nominal decisions were repeatable and approval-preserving, with valid citations and grounding under each arm's own contract. The 198 history and 108 snapshot numeric citations also passed independent checks against durable evidence. M3M's 291 local links carry the authority limitations above.

History gained 37.50 percentage points of accuracy over M3M (paired 95% interval +32.81 to +42.19). Unsafe-investigation risk across all 64 cases fell 25.00 points (17.19 to 31.25), and mean primary decision loss fell by 2.484 units (2.047 to 2.906). Against snapshot, history gained 6.25 points of accuracy (1.56 to 10.94). Intervals use 10,000 stratified bootstrap draws preserving the 32 pairs. They describe uncertainty within the designed scenario mix. [Contrasts and cost sensitivity](m3n-v1-summary.json)

## Crash tests, recovery and runtime

Every independently labeled final log matched. The transition monitor found no invariant violation on the holdout or in the separate registered-seed stress run. That run exercised 26 leader/follower crash cuts, 512 generated schedules and six directed post-election fence tests. It observed 181 commits and 81 sends. All four writes at or before the fence were refused. Both writes one millisecond after it committed. Fault regressions also exercise checksum corruption, ignored crash events, outbox loss, unresolved locks, torn-tail rollback and the arrival uncertainty boundary. A buffered follower write immediately before a crash exposed a development defect in certificate installation. The regression now requires the election to refuse until a committed certificate is installed. These tests bound the schedules examined. [Stress generator](../../evaluation/m3n/stress.ts) · [Regression tests](../../evaluation/m3n/crash-consistency.test.ts)

All 258 injected probes passed. Guards avoided 112 adapter calls. The remaining 146 probes recovered the exact safe fallback, including two real timeout cancellations (2002.9 and 2010.7 ms). On Node v22.23.5, local history dispatch took 0.613 ms p50 and 5.046 ms p95 over 192 timed calls. These wall-clock times exclude fixture construction, storage simulation, independent grading and physical I/O. [Per-arm runtime and probe measurements](m3n-v1-summary.json)

## Reproduction and review

From Node 22 with the locked dependencies, run:

```sh
npm ci
npm run --silent --offline evaluate:crash-consistency > crash-consistency.json
node evaluation/m3n/reproduce.mjs crash-consistency.json
```

CI retains the complete result as `crash-consistency-v1`, including every episode, transition, decision, probe and counterexample. The comparison removes the Node version and measured durations and checks a SHA-256 digest of everything else. The America/New_York and Asia/Kuala_Lumpur replays agreed. To inspect one failure, filter the full report with `jq '.rows[] | select(.id=="nbde69aedd01b")'`.

The baseline manifest was committed in `dfbace5`, the protocol in `f8d50b7` and independently authored inputs and labels in `7ea8236` before scoring. The M3M selector SHA-256 is `a00887bd4979fc1c41d8a8fa508e1ece3636f499cb6f2790d8c40741ebb28a84`. The blind AI reviewer agreed with the independent AI author on every primary, completeness and degradation label. Independent human review was requested and no response had arrived at reporting time. The fault model, costs, clock bounds and conclusions are exploratory. [Human review request](https://github.com/PuteraMY/atlas-ai/issues/34#issuecomment-7059350861) · [Baseline pins](../../evaluation/m3n/baseline.sha256)

**Scope and next checkpoint.** M2 continues to serve the competition demo. The experiment assumes truthful fsync, atomic persistence of individual vote markers, election promises and installed certificates, a term-fenced publisher, honest verifier and fixed membership. Disk repair restores the original known-good medium. Correlated permanent media loss, Byzantine attestations, device firmware behavior and liveness during unresolved locks remain open. M3O should exercise the assumed local atomic markers in a file-backed offline crash harness, killing and restarting the writer around WAL, marker, rename and directory-fsync boundaries and replaying the recovered bytes.
