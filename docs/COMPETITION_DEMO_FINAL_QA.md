# ATLAS AI — competition demo and final QA handoff

Status: **production deployment and final submission are not verified**. All dashboard telemetry is synthetic. The Node preview can optionally use a local Ollama model to select a read-only next check; the default is rules-only. Local provider transport was tested with injected HTTP responses, not a real model. Do not present those tests or offline M3 research as inference results.

## 3-minute demo script (English; optional Malay closing)

**0:00–0:25 — Context.** “Cloud incidents are hard to investigate because dashboards show metrics without the evidence behind a diagnosis. ATLAS AI brings a transparent incident replay, cited observations and a human approval boundary into one workspace.” Open the **Healthy baseline**, switch to **Error surge**, and point out the **Simulated data** and **Live telemetry not connected** labels.

**0:25–0:55 — Replay.** “We can inspect exactly what was observed rather than inventing a root cause.” Use **Play replay**, then **Pause**. Move the chart cursor to a different observation and demonstrate that manual seeking stops playback. Explain that the 12 synthetic observations span **09:00–09:55**.

**0:55–1:25 — Signal topology.** “This is a map of simulated signals, not a claim about real service dependencies.” Select a CPU or errors node in **Simulated topology**. Show that the selected metric, chart and timestamp stay aligned.

**1:25–2:05 — Evidence-first Investigator.** “Our diagnosis is grounded in observations, with uncertainty made visible.” In **Incident assessment**, click an evidence citation. Show that the chart jumps to the cited timestamp and metric. For the error scenario, the first observed threshold crossing is **09:40**, **6.1%** against a **5%** threshold; the latest error rate is **11.8% at 09:55**. Say that the exact time between sampled observations is unknown and that application or upstream causes are hypotheses, not proven facts.

**2:05–2:35 — Verification and failure behavior.** Choose **Check on server** when running the Node preview handler. The server confirms the **rule-based** diagnosis; it does **not** call a live model. If demonstrating offline mode, disconnect the browser only after the app loads, show that local evidence remains available, reconnect and retry. Do not attempt this segment on static-only hosting.

**2:35–3:00 — Accessibility and close.** Switch **EN/BM** and show the same evidence in Bahasa Melayu. “ATLAS AI prioritizes explainable evidence, uncertainty and human-approved action. Our advanced AI investigation policies remain separately evaluated offline; the shipped demo does not imply autonomous remediation.” Close on the dashboard.

## Capture plan (not yet recorded)

For a rules-only recording, build the app, then run `npm exec vite -- preview --host 127.0.0.1` with the local provider disabled (the default). Load the preview in Chrome and verify **Check on server** before recording; reconnect and retry if rehearsing offline. Use **Reset scenario** between takes to stop replay and restore the latest healthy observation. Keep the simulated-data labels in frame.

- 16:9 desktop recording, 1080p, legible typography; avoid mouse-overlay effects, stock animations, watermark or invented live metrics
- Optional 9:16 mobile proof clip: language switch, topology node selection, evidence citation, chart cursor and replay
- Record a clean voiceover; keep synthetic/live limitations visible
- Export MP4 only after watching the entire final render, verifying audio, text and no clipping
- Use original or properly licensed music, or no background music

## Provider rehearsal and rubric evidence

Use an already-installed, warm local Ollama model. Start Ollama with cloud features disabled (`OLLAMA_NO_CLOUD=1`), confirm that the tag is installed locally, and bind the ATLAS preview to loopback. Do not use hosted model tags. Set `ATLAS_OLLAMA_LOCAL_ONLY=1` and `ATLAS_OLLAMA_MODEL` to the installed tag in the server process environment, then run `npm run build` and `npm run dev` or `npm exec vite -- preview --host 127.0.0.1`. These are non-secret settings; leave them unset for normal Chromium QA. Do not enable this local preview on a public host.

With the same settings run `npx --no-install tsx evaluation/local-provider-cli.ts`. Record model tag/digest and hardware alongside the JSON report. It uses three paired attempts per frozen scenario, alternating order, without retries. Compare relevance on the actual delivered response, grounding, accepted selections, fallback reason counts and p50/p95 wall time. Invalid output in the healthy case can represent an empty selection, not evidence of correct model abstention. Report accepted AI results separately from fallback; this tiny fixture set cannot establish general accuracy or operator time savings. No local model was available in this run, and ClassAI prepaid-only billing was not verified, so neither model quality nor inference latency was measured.

| Coverage goal | Evidence or capture step |
| --- | --- |
| Meaningful AI use | After successful local verification, show the AI-selected read-only check and its citation. Otherwise use the rules-only script above. |
| Evidence and safety | Click a citation; show cursor alignment, uncertainty, and the human-approval notice. No action execution path exists here. |
| Scenario breadth and reliability | Rehearse healthy/latency, then an error surge or CPU saturation. Repeat a case without changing input. For failure demos show offline/retry and a timed-out request; explain that the timeout can be injected for repeatability. |
| Comparison | `npm run evaluate:provider` measured 4/4 rules vs 3/4 injected-policy relevance and 32/32 exact fallbacks in this run. This is offline test evidence, not live AI evidence. Manual comparison and any operator time savings remain unmeasured. |
| Accessibility and UI | Chromium tests exercise 1440px and 320px, EN/BM, keyboard, reduced motion, topology, replay and retry. The suite writes `desktop-en.png` and `mobile-bm.png` under `test-results/`. |

## Final release gates

- [x] Frontend integration merged into `main` through PR #46
- [x] PR #46 application CI and repository quality passed; latest browser job passed (8 existing Playwright tests plus new replay test in subsequent CI)
- [ ] Independently review the generated `desktop-en.png` and `mobile-bm.png` under `test-results/` against the selected design reference. Captured in Chrome; visual sign-off is still pending.
- [x] Chromium production-build tests verified keyboard focus, reduced motion, replay pause/seek/reset, evidence-to-chart alignment, EN/BM, and offline recovery with retry. Issue #48 run: 13 browser tests and 318 unit tests passed; lint, typecheck and build passed.
- [ ] Confirm server-backed preview deployment supports `POST /api/diagnose`; static-only deployment cannot confirm on server
- [ ] Capture and review the final 2–4 minute MP4 demo
- [ ] Confirm whether the organizer requires public repository access. GitHub reports the repository is **private**; no visibility changes were made.
- [ ] Verify the event's Devpost entry, eligibility, deadline, required form fields and assets (including video and screenshots), and any organizer-specific rules before submission.
- [ ] Obtain explicit approval before any production deployment or external submission

## QA reproduction

Use Node 22+. Run `npm ci`, `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`, and `npm run test:browser` with Playwright Chromium installed. See [M3B walkthrough](M3B_WALKTHROUGH.md) for existing detailed browser and offline scenarios. Review the PR #46 GitHub Actions logs for CI evidence. Do not treat passing CI as visual sign-off.

## Submission description (draft; verify competition rules)

**ATLAS AI** is an evidence-first cloud incident investigation prototype. It replays synthetic infrastructure signals, connects diagnosis citations to the exact observation, presents an explicitly simulated signal topology, and supports English and Bahasa Melayu. The local diagnostic baseline uses deterministic rules and communicates uncertainty and human approval requirements. Separate offline research evaluates AI-assisted investigation selection and fault-tolerant evidence policies. The competition demo does not use live cloud telemetry or claim autonomous remediation.
