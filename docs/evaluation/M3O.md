# M3O · What can a restarted process prove from a WAL?

M3O history passed both registered gates on the 32 frozen synthetic episodes. It authorized zero investigations on the 16 episodes where the receiver lacked recoverable quorum or acknowledgment evidence. It chose the correct investigation in all 13 verified actionable cases. Frozen M3N history accepted four certificates after their on-disk support had been damaged. Three led to investigations and one to a monitoring decision. [Protocol](M3O-PROTOCOL-v1.md) · [Paired measurements and cost intervals](m3o-v1-summary.json)

## What actually survived process termination

Each episode creates a private temporary directory for three logical voters, a decision journal and a receiver inbox. A Node child writes a versioned header, sequential registry entries and a seal to a staged WAL. It writes part of the segment, finishes the segment, calls file fsync, renames it and syncs the containing directory. Each voting node publishes its own checksummed vote binding its identity, term, leader, transaction, revision, witness and SHA-256 of the entire WAL. The leader rereads both named replicas before publishing the quorum decision. A separate inbox publication represents transport. A lost receipt affects what the receiver can present even if the inbox retains a send. [Storage implementation](../../evaluation/m3o/wal.ts)

At a selected boundary, the worker reports the stage and receives SIGKILL. The controller verifies both the final stage and the OS termination signal. A second Node process receives only the registry identity and opens the directory afresh. It decodes the bytes, verifies sequence, content root, seal horizon, named voter markers, quorum decision and inbox linkage. The diagnostic layer can look up only the digest of a presented receipt that could have been sent by its earliest possible arrival. [Process controller](../../evaluation/m3o/harness.ts) · [Receiver and independent grading](../../evaluation/m3o/measure.ts)

| Frozen episode | Recovered files | Diagnostic result |
|---|---|---|
| `vec09a83a3e01`, kill during append | Voter B had 1,546 scratch bytes and no named WAL. | Both history policies withheld. |
| `v085fdec35ad1`, kill immediately after rename | All 3,092 WAL bytes were visible by name on B before directory fsync. B had no vote. | M3O refused certification. |
| `v67f2491b5645`, kill with a staged second vote | B had the complete WAL and a 449-byte vote scratch file. Its named vote was absent. | M3O refused certification. |
| `v20830bc7ef7f`, replay after send | An intact vote from A appeared in B's directory. Its voter identity did not match. | M3N chose CPU investigation. M3O withheld. |
| `v1a769f2c2f35`, lost receipt | Both votes, the decision and the send survived. The receiver had no corresponding receipt. | Both history policies withheld. |

Across the holdout, 16 writers were killed. Recovery verified 20 quorum decisions and 17 sends. Only 16 episodes supplied timely verifiable receipts. Three recoverable decisions lacked a send. Four other worlds retained publication markers but had lost the original quorum evidence. The artifact preserves their IDs and both policies' decisions. [Frozen corpus and blind review](../../evaluation/m3o/v1/README.md)

## Diagnosis and cost

| Policy | Correct decisions / 32 | Correct primary / 13 | Unsafe / 16 unverifiable | False accepts / rejects | Abstention precision | Abstention recall | Mean loss, primary / caution / delay |
|---|---:|---:|---:|---:|---:|---:|---:|
| Frozen M3N history | 28 | 13 | 3 | 4 / 0 | 14/14 | 14/18 | 0.906 / 1.813 / 0.469 |
| M3O snapshot | 26 | 7 | 0 | 0 / 0 | 18/24 | 18/18 | 0.375 / 0.188 / 1.500 |
| M3O history | 32 | 13 | 0 | 0 / 0 | 18/18 | 18/18 | 0 / 0 / 0 |

Snapshot independently passed the safety gate but scored 53.85% on verified actionable cases. Six eligible investigations were deferred. History selected five CPU, four latency and four error investigations, monitored one healthy episode and abstained on 18. Its 117 numeric citations linked the observed packets and grants to the recovered seal and WAL digest. Snapshot produced 48 validated links. M3N's 141 links were graded against its frozen local evidence contract, with file support evaluated separately.

History gained 12.50 percentage points of accuracy over frozen M3N. All four differentiating pairs were in the media-integrity stratum and each contributed the same gain. The stratified, pair-preserving bootstrap consequently gave a degenerate 95% interval of +12.50 to +12.50 points. It gives no estimate of how often real media faults occur. Over all 32 episodes, unsafe risk fell by 9.375 points (95% interval 3.125 to 12.50) and mean primary loss fell by 0.906 units (0.719 to 1.000). Against snapshot, history gained 18.75 points of accuracy (6.25 to 34.375). Costs and thresholds remain provisional.

## Fences, availability and limits

A supplemental test varied each of the six required named WAL, vote, decision and delivery files across all 64 presence combinations. Only the complete set supported certification. Other directed tests interrupted publication of the commit, inbox and handoff at staged file fsync, rename and directory-sync boundaries. For process death, rename into the inbox is the instant a message becomes visible. The writer completes the quorum decision's directory fsync before publishing that message. A fresh process can observe the message before the inbox directory's own fsync. That observation establishes process visibility on the test filesystem.

Handoff requires an intact committed prefix. A named vote without its matching handoff decision blocks either writer from extending the registry. A recovered decision with the required votes transfers the term and inclusive fence. The previous leader is then refused, a backdated append is refused, and the new leader can append an entry effective one millisecond after the fence. An unsent quorum decision can be inherited without creating a receipt. Checkpoint v1 models one initial sealed interval and serialized writers. It does not demonstrate leader election among concurrently partitioned machines. [Directed crash schedules](../../evaluation/m3o/wal.test.ts)

The three logical nodes share one OS, disk abstraction and page cache. The send uses a local fixture inbox and the receiver proof uses an honest lookup. The checksums detect inconsistency under the declared faults. They do not authenticate a malicious host or distinguish a coordinated rollback of every file. Negative decisions can last indefinitely after unresolved votes. No experiment here cut power, tested dishonest firmware, or established physical durability. M2 continues to serve the competition demo.

## Reproduction and adjudication

```sh
npm ci
npm run --silent --offline evaluate:wal > file-wal.json
./node_modules/.bin/tsx evaluation/m3o/reproduce.ts file-wal.json
```

The two CI jobs retain the full file observations, hashes, votes, decisions, citations, per-episode recovery times, counterexamples and gates in `file-wal-v1` and `file-wal-node24-v1`. The verifier compares the complete functional output to the committed reference after removing environment metadata and measured durations. Counts, byte lengths, checksums and individual outcomes participate in the hash. The timings separately measure a fresh recovery process including interpreter startup, and a receiver dispatch after recovery. [Reference measurements](m3o-v1-summary.json)

M3N was frozen in `afdf96c`, the experiment was registered in `47f9b76` and the 16 matched pairs were frozen in `b10cd65` before scoring. The independent AI author and blind AI reviewer agreed on all primary, completeness and degradation labels. Human review was requested for durability assumptions, fencing, clocks and decision costs. No independent human response had arrived at reporting time. Conclusions are exploratory. [Operator review request](https://github.com/PuteraMY/atlas-ai/issues/39#issuecomment-7062792913)

**M3P recommendation.** Test power-loss behavior in a disposable block-device or VM filesystem harness. Interrupt or reorder writes around directory fsync, reboot from the image and replay the same quorum and immutable-horizon checks. Keep the data synthetic and compare the resulting image with the process-kill evidence before considering a product change.
