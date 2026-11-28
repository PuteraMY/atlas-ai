# ATLAS AI
ATLAS AI is an evidence-first cloud incident investigation prototype. When a dashboard shows a spike but not why it matters, ATLAS links the assessment to the exact sampled observation. Operators and trainees can replay synthetic incidents, trace cited signals on a simulated topology, and inspect uncertainty before deciding what to check next. It does not connect to live cloud telemetry or execute remediation.

```mermaid
flowchart LR
  Fixtures[Synthetic telemetry] --> Browser[Dashboard, replay and local rules]
  Browser -->|Same-origin scenario ID| Node[Node diagnosis endpoint]
  Node --> Rules[Deterministic rules and evidence]
  Rules -->|Validated assessment| Browser
  Fixtures --> Lab[Opt-in trained ML / neural / fusion research lab]
  Lab -. experimental scores only .-> Browser
  Research[Offline AI evaluation] -. not on operational path .-> Rules
```

## Competition review

Choose **Start investigation** to open the error-surge replay. Select the first threshold crossing, compare it with the latest cited observation and request server confirmation. English and Bahasa Melayu use the same evidence and thresholds. Scroll to **Experimental model lab** and select **Run experimental AI models** to execute frozen ML, neural and fused model weights on the selected synthetic scenario. The research scores are not qualified production confidence and never override the M2 diagnosis. The portable owner preview includes the local replay and fallback. The Node version also serves the confirmation API. [Screenshots, review instructions and competition description](docs/PHASE6C_RELEASE.md) · [Frozen model qualification](docs/PHASE6A.md)

## Run the diagnostic replay locally

Use Node 22 or later. Run `npm ci` and `npm run dev`. Select a synthetic scenario and choose **Check on server** under **Incident assessment**. The local finding appears immediately. A successful request confirms the rule-based assessment and its cited evidence. If the request fails, the dashboard keeps the local assessment and offers a retry.

For a built-client check, run `npm run build` followed by `npm start`, then open `http://127.0.0.1:8080/`. Install with `npm ci` (including build/runtime tooling); the server defaults to loopback and accepts `PORT` and `ATLAS_HOST`. Both local servers handle `POST /api/diagnose` with an `application/json` body such as `{"scenario":"latency"}`. Allowed scenarios are `healthy`, `latency`, `errors` and `saturation`. The response contains the scenario and M2 diagnostic result including source, observation time, citations, uncertainty and approval requirement. Invalid JSON or fields return 400, unsupported methods 405, oversized bodies 413 and incompatible media types 415.

The frontend and endpoint use deterministic simulated telemetry. The default server has no model provider configured and needs no credentials. Automated tests inject an adapter to exercise the evidence-constrained AI selection path, deadline and fallback. Serving only the static `dist/` directory provides the local rule assessment. Server confirmation requires the Node handler. No qualified, publicly accessible production hosting is claimed; a password-protected owner preview is used for review.

Follow the [three-minute competition walkthrough](docs/M3B_WALKTHROUGH.md) to explore the error-surge timeline, select evidence and demonstrate recovery. It includes browser verification instructions and English and Bahasa Melayu screenshots.

Run `npm run typecheck`, `npm run lint`, `npm test` and `npm run build` to verify the checkpoint.

## Verify optional local AI

The dashboard defaults to rules. On a trusted workstation, start Ollama on loopback with `OLLAMA_NO_CLOUD=1`, pull and warm a free local model, and confirm its digest and residency via `/api/tags` and `/api/ps`. With a local tag set in `ATLAS_OLLAMA_MODEL`, run `ATLAS_OLLAMA_LOCAL_ONLY=1 npm exec vite -- preview --host 127.0.0.1` after building. The preview process must inherit both variables. Select a synthetic incident and choose **Check on server**. Only the explicit AI-selected status indicates an accepted model result; a fallback still shows the rules assessment.

On the tested two-vCPU runner, three local models ran but none produced an accepted investigation within the two-second deadline (36/36 fell back). The competition recording uses the stable rules diagnosis for operational assessment and labels the opt-in trained models as experimental research. See the [final QA handoff](docs/COMPETITION_DEMO_FINAL_QA.md#local-inference-evidence--2026-11-25) for benchmark results, reproducible dashboard checks, model footprints and the private deployment proposal.

## Evaluate investigation selection offline

After `npm ci`, run `npm run --silent --offline evaluate:provider` to print the measured JSON report. The runner uses synthetic fixtures and injected adapters, including four real two-second timeout probes. It requires no credentials. See the [M3C protocol and reference results](docs/evaluation/M3C.md).

Run `npm run --silent --offline evaluate:holdout` for M3D's frozen 32-episode corpus. All three policies matched 20 primary investigations. Each delivered six of twelve required abstentions. The shipped deterministic assessment remains the competition baseline. [M3D results and reproduction instructions](docs/evaluation/M3D.md)

Run `npm run --silent --offline evaluate:history` for the frozen M3E history and explicit-abstention study. The experiment scored 36/36 on its synthetic temporal-priority rubric. M2 remains the baseline for the dashboard and server confirmation. [Results, contract and study limits](docs/evaluation/M3E.md)

Run `npm run --silent --offline evaluate:factorial` for the preregistered M3F comparison of snapshot/history and forced selection/explicit abstention. The experiment runs outside the application. [Factorial effects, limitations and reproduction](docs/evaluation/M3F.md)

Run `npm run --silent --offline evaluate:cost` for the M3G study of missing frames, cadence changes, investigation cost and exact fallback. The history arm reduced average loss but failed the stale-data safety gate. [Results and reproduction](docs/evaluation/M3G.md)

Run `npm run --silent --offline evaluate:freshness` to reproduce M3H's paired comparison at a declared replay decision time. It measures the cost of acting on stale or missing observations and checks source verification on faults. [Freshness contract, results and limitations](docs/evaluation/M3H.md)

Run `npm run --silent --offline evaluate:sources` for M3I's paired study of independent metric clocks, packet arrival order and calendar boundaries. [Measurements, compatibility limits and reproduction](docs/evaluation/M3I.md)

Run `npm run --silent --offline evaluate:clock-trust` to compare frozen M3I with clock- and restart-aware policies on 32 new matched pairs. [Clock trust, decision costs and reproduction](docs/evaluation/M3J.md)

Run `npm run --silent --offline evaluate:provenance` to replay M3K's frozen pairs around delayed calibrations, restarts, supersessions and revocations. The report links each M3K numeric citation to the control records available at its decision time. [Results, gates and reproduction](docs/evaluation/M3K.md)

Run `npm run --silent --offline evaluate:completeness` to replay the M3L matched pairs and inspect which authority checkpoints covered each decision. The receiver and the independent authority-log grader have separate inputs. [Registry completeness, measurements and limits](docs/evaluation/M3L.md)

Run `npm run --silent --offline evaluate:failover` to test whether a new authority leader inherits previously acknowledged registry intervals after a crash or partition. [Failover model, measured outcomes and reproduction](docs/evaluation/M3M.md)

Run `npm run --silent --offline evaluate:crash-consistency` to replay crashes between append, fsync, majority commit and acknowledgment delivery. [M3N results, counterexamples and artifact verification](docs/evaluation/M3N.md)

Run `npm run --silent --offline evaluate:wal` to terminate a WAL writer at registered boundaries and reconstruct quorum evidence from temporary files. [File-backed recovery results and reproduction](docs/evaluation/M3O.md)

The Phase 6A technical candidate serves rules-first diagnoses with a versioned evidence contract. Reproducible offline experiments document the trained model, predictive warnings, verified citations and failed release gates. [Technical results and Claude handoff](docs/PHASE6A.md)

## Phase 6C and trained AI research lab

The present dashboard preserves the original M2 evidence-first diagnosis while adding a distinct **opt-in** browser model lab ([PR #62](https://github.com/PuteraMY/atlas-ai/pull/62)). The lab runs actual frozen Phase 6A trained ML, neural and fusion weights on synthetic replay inputs with five-minute timestamps. Click **Run experimental AI models**, compare the three calculated research scores and switch scenarios to recompute them. It uses no paid model API and cannot act on infrastructure.

The frozen qualification did **not** approve these models for production: ML recall 85.63%, neural 82.29%, and fused 84.20% on the documented synthetic protocol. Do not present those results as real-world accuracy or the lab scores as validated confidence. The human-reviewed incident evidence and fallback remain the source of operational decisions. [Experimental demo notes](docs/EXPERIMENTAL_AI_DEMO.md).
