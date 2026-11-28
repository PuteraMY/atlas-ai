# Architectural decisions

## Rules-only production entrypoint

Serve the built dashboard and same-origin diagnosis from a dedicated Node process rather than Vite preview. Bind to loopback by default, preload only build artifacts, and bound uploads, connections and diagnosis admission. Do not construct a model adapter in this entrypoint. Public ingress still requires authenticated TLS and per-principal rate controls.

## Phase 4D-8 / 4E-3: separate observability from inference

Keep the enriched schema and experiments offline. Compare legacy and enriched arms on the same trajectories, gate features by arrival time, and give the deterministic control the same observations as learned models. The detector met development recall and false-alert targets; the candidate policy did not establish safe delivery. Do not enable either without independent qualification. See [development results](COMPETITION_DEMO_FINAL_QA.md#phase-4d-8--4e-3--enriched-telemetry-development).

## Phase 4D: local Hybrid AI remains evaluation-only

The live preview is rules-only. The benchmark uses the same nonhistorical assessment boundary as the preview; the frozen M3 assessment remains byte-for-byte unchanged. `ATLAS_OLLAMA_DEADLINE_MS` accepts 1–5000 ms, defaults to 2000 ms, and reserves 100 ms at the ceiling for verification and response handling. No retry is issued inside inference. Current threshold crossings become ranked index choices; the canonical evidence verifier still controls acceptance. Snapshot eligibility does not establish temporal causality or calibrated abstention.

November 26 CPU pilot: Ollama 0.13.5, cloud off, two AMD EPYC 9V45 vCPUs, ~7.7 GiB RAM, zero VRAM. The recovered structured-output adapter at the new deadline accepted 0/12 per model: Qwen 11 timeouts/1 invalid output (4908.7 ms p95), SmolLM2 5 timeouts/7 invalid outputs (4903.3 ms p95). After preload, warmup and compact index output, one attempt per existing development fixture accepted 3/3 eligible for `qwen2.5:0.5b` (4761.8 ms p95 over four requests) and 1/3 for `smollm2:135m` (1747.7 ms p95 over four requests). Preload/warmup took 871/6730 ms and 436/2439 ms respectively, outside the warm request timings. The healthy case made no model call. Rules alone were relevant and grounded on 4/4, so these results do not show incremental usefulness. Fresh labeled holdout, chronology comparison, cold request distribution and qualification remain open.

## Phase 4D-5 / 4E: keep learned experiments offline

Use independently verified citations and calibrate the acceptance cutoff on a split separate from model fitting. Measure abstentions and delivered fallback choices separately: replaying chronology exactly preserves its unsafe choices on ambiguous synthetic episodes. None of the rankers met coverage and delivered safety gates, and no detector met both recall and false-alert gates. Do not add a runtime flag or evaluate the final temporal holdout on these configurations. See [final QA](COMPETITION_DEMO_FINAL_QA.md#phase-4d-5--learned-ranking-did-not-qualify) for the protocol and results.

## ADR-001: Competition-first, evidence-driven development
Status: proposed.
Use a deterministic simulated incident as the initial end-to-end vertical slice, explicitly labeled as simulated. Integrate real read-only cloud data only after security and competition requirements are confirmed.

## ADR-002: Human approval for actions
Status: proposed.
No automatic destructive or cost-incurring cloud actions. Every proposed remediation requires approval and audit evidence.

## ADR-003: Cloud AI provider separation
Status: proposed.
Keep model routing server-side, optional, bounded and replaceable; no keys or raw secrets in client code.

## ADR-004 — M3A diagnosis boundary

The M2 validator and deterministic fallback landed in [#6](https://github.com/PuteraMY/atlas-ai/pull/6). M3A builds on the evidence dashboard commits from [#7](https://github.com/PuteraMY/atlas-ai/pull/7). The [Claude architecture review](https://github.com/PuteraMY/atlas-ai/actions/runs/44544626589) proposed a scenario-only request and optional server-side inference. At the audited main revision `c3e7c82`, the repository had a Vite client and rule engine with no HTTP service or deployment configuration.

M3A adds a same-origin Node handler to Vite development and local build preview. The dashboard displays the current scenario's local result immediately. An explicit check posts only the scenario ID. The handler rebuilds the canonical demo evidence and returns the existing M2 result with a disabled-provider reason. A five-second client deadline, an 8 KiB response limit and comparison with the selected fixture protect the display against hangs, stale results and untrusted response text. The application never accepts customer telemetry or provider output over this route. Missing evidence produces an empty assessment.

The server exposes an optional adapter interface for selecting a read-only investigation check from a canonical snapshot. Its only accepted output is a known check ID and a single matching evidence ID whose metric exceeds the corresponding M1 threshold (inclusive). The application owns all displayed text. The existing M2 validator binds the diagnosis to the snapshot and preserves deterministic severity and approval. Both server and client validate this selection. Errors, invalid output or a two-second adapter deadline return the rule result. Only automated tests inject an adapter. The shipped route has no provider configured.

A live provider still requires an approved integration, a scoped prompt, authorization, quotas and spend controls. The existing M2 candidate validator alone cannot establish whether arbitrary prose follows from a cited metric.

### Competition preview extension

The production proposal is a same-origin Node endpoint behind authentication, with Ollama bound to private loopback and inference egress disabled after provisioning. Keep rules as the default: the tested CPU models did not meet the existing deadline and selection contract. Gate opt-in on benchmark and dashboard acceptance for the pinned model and hardware; see the [final QA evidence](COMPETITION_DEMO_FINAL_QA.md#local-inference-evidence--2026-11-25). This is not a deployed architecture.

Vite dev and Node preview can opt into a loopback Ollama adapter. The operator must disable Ollama cloud features and select an installed local model. The adapter allows one in-flight request per instance, caps response bytes and generated tokens, and forwards the existing two-second abort signal. It cannot submit actions or replace the rule diagnosis; it can select only a validated next check. Rules remain the default and the fallback. No hosted provider, credentials, or public deployment were added.

## ADR-005 — Link the replay cursor to canonical evidence

The client derives timeline events from the selected scenario's samples, using the same inclusive thresholds and severity precedence as the diagnostic engine. Historical replay points are observations. The M2 diagnosis continues to cite its latest snapshot. The selected chart point can change without changing that diagnosis.

A citation resolves against the active fixture by metric, observation time and value. Changing scenarios remounts the replay, resets its selection and cancels a pending M3A confirmation. A native range control, a text readout and an observation table expose the same data to touch, keyboard and screen-reader users. The local font and SVG chart need no remote requests. Translations apply to application-owned findings and validated investigation choices in the presentation layer. The diagnostic wire contract remains canonical.

## ADR-006 — Compare offline investigations against the shipped assessment

M3C runs the existing server assessment with its disabled-provider path and with a scripted, evidence-only selector. The runner stays outside the application bundle. A predeclared scenario rubric scores the actual returned investigation and distinguishes citation validity, threshold support and primary-incident relevance. Fault cases require exact baseline restoration apart from the expected reason. Measured CLI timings use the real server deadline. Unit tests use virtual time for deadline assertions.

The reliability gate and the comparison of usefulness are separate outcomes. A passing harness can report that the baseline outperformed the injected selector. See the [evaluation protocol and measurements](evaluation/M3C.md) and [provider enablement gates](evaluation/ENABLEMENT.md).

## Phase 2C — Do not enable hybrid investigation selection

Use the offline chronology control as the comparator for any future local model trial, not just the terminal snapshot. It picks the longest uninterrupted active breach, abstains on tied leaders, and verifies incomplete windows. This is investigation priority, not root cause. A failed model attempt restores the offline chronology result; the shipped M2/M3 fallback remains unchanged.

Run `npm exec --offline tsx -- evaluation/phase2c.ts` for controls and fault probes. With cloud-disabled loopback Ollama and an installed local model, run `ATLAS_OLLAMA_LOCAL_ONLY=1 npm exec --offline tsx -- evaluation/phase2c.ts smollm2:135m`. The latter prints per-case JSON even when the model gate fails. On 20 newly authored synthetic windows, snapshot rules matched 12 labels and chronology matched 20 (8 paired wins, no losses); 41/41 fault probes passed. This pilot used authored, not independently adjudicated labels, and favors chronology by construction.

On Ollama 0.13.5 CPU-only, the hybrid accepted 23/24 attempts; all 23 were grounded but only 8 were primary-relevant. One timeout restored chronology, giving 9/24 relevant deliveries on attempted rows. Attempt p95 was 1,507 ms; completed-generation p95 was 1,379 ms (23 samples, excluding the timeout). Warmup was separate (4,575 ms). The existing snapshot CLI accepted 0/12 at 2,003 ms p95; rules fallback accounted for all 12 relevant deliveries. Keep model selection offline: format validity and evidence grounding did not establish usefulness, and repeated attempts on eight distinct windows do not establish general latency or quality.

## ADR-007 — Keep the ranking experiment offline and preserve the scenario boundary

The Node route regenerates a whitelisted demo scenario and delegates to the same sample assessment used by the offline evaluator. Only the evaluator loads the versioned corpus. A selector sees a copy of the latest evidence and an abort signal. Once the deadline fires, even a provider that resolves inside its abort listener receives the timeout fallback. The M2 rules own severity, the finding and the default investigation.

Retain the deterministic competition baseline. Neither scripted selector recovered the temporal priority in both members of a matched pair, and the public response has no explicit ambiguous-evidence outcome. Keep the frozen policies and labels available for regression. Any future history-aware selection or delivered abstention needs its own contract review and a newly held-out comparison. [Preregistered results](evaluation/M3D.md)

## ADR-008 — Evaluate bounded history and explicit abstention outside the demo route

M3E exposes four synthetic frames to an offline selector. The versioned projection preserves metric identity, timestamps, thresholds, units and missingness. A successful decision can request a read-only investigation, continue monitoring or explicitly abstain. Only a dispatch or validation failure restores the exact M2 response. The evaluator checks citation provenance and temporal priority against the source window.

Retain M2 for the dashboard and server confirmation. The paired improvement under a designed temporal rubric warrants a human-adjudicated offline comparison isolating chronology and abstention. [Study measurements and limitations](evaluation/M3E.md)

## ADR-009 — Separate chronology and permission to abstain in the offline evaluation

All four experimental arms share the selector, validation boundary, thresholds, citation convention, tie-break and fault recovery. Evidence is projected before dispatch. An ambiguous snapshot can support several checks while providing no information about which breach started first. A visible history can resolve that ordering, or justify an explicit abstention for tied onsets or missing observations. Keep M2 in the competition demo and use a human-labeled offline checkpoint before considering any product change. [Factorial study](evaluation/M3F.md)

## ADR-010 — Score freshness at the scheduled decision time

M3G evaluates M2 and the four frozen factorial arms on the readings that actually arrived. A separate expected terminal clock lets the grader distinguish missing measurements in an arrived frame from an entirely absent frame. Nominal fallbacks remain in the accuracy and cost denominators. Injected faults are tested separately for exact deterministic restoration.

Retain M2 for the demo. The history-aware arm reduced expected synthetic loss but acted on stale observations in every absent-end episode. An offline contract with a decision clock and explicit stale-data handling is the next evaluation target. [Decision-cost study](evaluation/M3G.md)

## ADR-011 — Verify the latest expected frame before recommending an investigation

Give the offline experiment a trusted synthetic schedule independent of observation arrival. Classify the frame at the replay decision time and retain missing-slot information even when the last observation is stale. A degraded end bypasses the selector entirely. Eligible observations use the bounded history dispatch, and selection failures deliver an explicit request to verify telemetry. The paired strict-cadence arm measures the effect of allowing irregular intervals.

Keep M2 in the application. The new contract was evaluated on a deliberately balanced synthetic corpus using provisional shared-frame assumptions. A product contract needs independently reviewed freshness budgets for the actual sources and metrics. [M3H study](evaluation/M3H.md)

## ADR-012 — Use a replay cutoff and a separate expected slot for each required source

M3I evaluates three independently sampled synthetic streams. The receiver clock determines which packets exist at decision time. Validated UTC observation times establish the latest value and observed breach order. A source-specific skew window expresses uncertainty in that order. The experiment verifies telemetry on an untrusted, conflicting, stale or missing required end. The packet selector and compatibility bridge are used only by the offline runner.

Retain M2 in the demo. The operator budgets, label rubric and designed counterfactual population need independent external validation before changing a product decision. [Source-clock study](evaluation/M3I.md)

## ADR-013 — Bound event time and isolate histories across restart and cadence changes

The offline M3J experiment uses receiver uncertainty to determine packet visibility, a synthetic control-plane ledger to identify source epochs and cadence segments, and calibration plus drift to bound observation time. Verify telemetry when a required end cannot be certified across those bounds. Only observations in the active epoch and segment can support the observed breach order. Fingerprint the earlier selector before constructing new cases so the comparison continues to exercise the merged implementation.

Keep M2 in the competition route. The positive synthetic result justifies validation of clock assumptions and control-plane provenance before any product proposal. [M3J measurements and limits](evaluation/M3J.md)

## ADR-014 — Reconstruct calibration and restart authority at decision time

In the offline M3K experiment, distinguish when a control record took effect from when the receiver could first rely on it. Resolve each required source's calibration and restart chains as of the replay cutoff. A missing parent, fork, revocation or uncertain boundary requests telemetry verification. Bind numeric citations to the packet, active calibration and restart, so later revisions cannot rewrite an earlier decision.

M2 serves the competition demo. The experiment assumes a single fixture-attested registry and a declared uncertainty bound. Production consideration requires independently reviewed trust and cost assumptions and a way to detect missing registry events. [M3K study](evaluation/M3K.md)

## ADR-015 — Require evidence of registry completeness through the decision horizon

The M3L offline receiver requires an attested finality statement for its own registry and recipient. It verifies receipt, generation consistency, a contiguous committed prefix and coverage through the latest plausible decision time. The authority must prevent later records from changing the meaning of that prefix through the sealed horizon. After completeness succeeds, M3K still validates grant lifecycle, calibration, restart history and telemetry. Each numeric citation carries its acknowledgment digest and both grant sequence numbers.

Keep the full authority log in the grader and M2 in the competition route. Missing acknowledgments, unverifiable finality and withheld sequences require source verification. Production consideration depends on an operator-reviewed authority capable of enforcing the prospective guarantee. [M3L study](evaluation/M3L.md)

## ADR-016 — Back registry finality with a durable majority fence

M3M evaluates a fixed three-voter authority offline. A successful seal atomically persists the committed prefix, generation and inclusive effective-time fence on a majority before issuing a witness. A newly elected leader inherits that state. Later writes inside the sealed interval are rejected. A receiver verifies which term, leader, quorum and durable revision issued each visible acknowledgment before trusting it through the decision horizon.

M2 continues to serve the competition route. The simulation assumes an atomic majority transition and persistent, honest voters. A partial-write and recovery study is needed to establish whether those assumptions can be implemented in a storage protocol. [M3M results and limits](evaluation/M3M.md)

## ADR-017 — Require a durable quorum and a causally deliverable seal

M3N models a WAL image, its persisted vote, the installed quorum certificate and the transmitted acknowledgment as distinct events. Elections inherit only certified prefixes that cover all participating vote locks. Recovery discards incomplete work and can withhold leadership when a quorum cannot establish the latest commit. Numeric citations require evidence that the issuing term published the committed seal by the receiver's earliest plausible arrival.

Keep this experiment offline and M2 on the competition route. Atomic local markers, truthful fsync and term-fenced publication remain assumptions for file-backed validation. [M3N results and counterexamples](evaluation/M3N.md)

## ADR-018 — Reconstruct authority evidence from named WAL and quorum files

M3O isolates three logical voters in private temporary directories. Each process stages a versioned WAL, syncs its bytes, renames the segment, syncs the directory and publishes a separate node-bound vote. The quorum decision and simulated receiver inbox are distinct publications. A fresh process reconstructs the exact prefix, term, voters and acknowledgment from recovered bytes. The diagnostic policy can verify only evidence it has received by decision time.

Use M2 for the competition demo. Process termination can leave dirty cache pages and renamed files visible. Filesystem-level power-loss and real multi-host durability require separate validation. [Study and counterexamples](evaluation/M3O.md)

## Frontend checkpoint — Share one replay cursor

The Investigator presents cited observations before interpretation. Citations, timeline events, and the simulated signal topology share the existing chart cursor. Topology nodes show the selected fixture sample, not inferred service dependencies or live infrastructure. They neither request data nor perform actions. Server confirmation and the deterministic M2 baseline are unchanged.

## Phase 2C — Keep learned telemetry detection offline

Run `./node_modules/.bin/tsx evaluation/phase2c-ml/cli.ts` with the existing dependencies to reproduce the synthetic rules/LR/autoencoder comparison. Split by whole episode, fit on training only, select learned thresholds by validation frame F1, and reserve final episodes (including three final-only families) for scoring. Recovery frames are negative; an alert after an incident ends is not a detection. The rules arm calls the shipped detector unchanged, but sees only the current frame; the learned arms see the two preceding frames as well.

Keep M2 unchanged. This is a single seeded, same-generator study, not independent field validation. The learned models improved final frame F1 but raised more false alarms than rules. The autoencoder in particular alerted on 210 of 336 recovery frames. Neither result supports replacing the runtime policy.

## Phase 6A — Preserve the rules release after independent qualification

Serve the deterministic assessment and opt-in evidence contract on the competition route. The trained CPU and constrained language policies remain offline. The original wire format prevented routing, and the time-normalized study missed the coverage threshold. Cold local HTTP inference exceeded the latency gate. A prospective study must address the measured misses on flapping capacity and missing signals and beat the matched chronology control. [Measurements and release handoff](PHASE6A.md)


## Phase 6C — One replay cursor for the reconstructed workspace

Use the tagged Phase 6A Node and shared M2 contracts for the competition UI. The browser derives KPI values from the latest fixture observation and uses a separate selected timestamp for topology, chart inspection and replay. An evidence citation selects its original timestamp and metric. The fourth KPI uses the observed request count. Source and assessment endpoints in the topology represent stages in the synthetic replay. Static artwork has no telemetry semantics.

Distribute a self-contained client through the reviewed commit's CI artifact for offline visual review. Full server confirmation uses the existing same-origin Node process. [Release handoff and architecture](PHASE6C_RELEASE.md)


## Phase 6D — Reference-matched cloud operations dashboard without false live claims

The owner-selected visual reference depicts a cyan/indigo cloud operations dashboard, with hero artwork, scenario KPI cards, service topology, investigation timeline, AI investigator, replay and an action checklist. Implement its hierarchy through real responsive React controls and CSS on the existing Phase 6C frontend; **never use the static illustration itself as a noninteractive page background**. Reuse the original reviewed cloud/globe artwork assets and the existing evidence and synthetic fixtures.

Place the hero at the top, followed by the incident and KPI row, topology and investigator side-by-side, then plots/replay/action guidance. Keep four working synthetic scenario selections, an opt-in trained ML/Neural/Fusion research lab, BM/EN, 320–1920px layouts, linked evidence and safe read-only server assessment. The responsive sidebar links target real page sections. Investigator phases distinguish observed evidence, review of a hypothesis and pending human approval; they do not assert verified causation.

The reference contains decorative uptime, resource counts, a 94% model confidence and a one-click remediation CTA. These are **not supported by ATLAS's real telemetry or qualified models**, so the implementation deliberately substitutes actual synthetic sample counts, scenario state, explicitly unconnected live telemetry and the approval-gated read-only guidance. No fake availability, live-cloud traffic, root cause, remediation automation or qualified probability is presented. Production remains isolated; PR review, CI and owner approval are required before merge or deployment.

Verification: reference-dashboard.spec.ts captures actual Chromium desktop (1440px) and mobile (390px) screenshots after selecting Error surge, and checks provenance and navigation to real trained-model inference. Other screenshots exercise widths 320–1920px and the existing browser scenario/replay regression suite.
