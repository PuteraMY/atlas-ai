# ATLAS AI — competition demo and final QA handoff

Status: **production deployment and final submission are not verified**. All dashboard telemetry is synthetic. The Node preview can optionally use a local Ollama model to select a read-only next check; the default is rules-only. Local CPU inference was exercised with Ollama, but no tested model delivered an accepted selection within the existing deadline. Use the rules-only recording script. Do not present injected controls, offline M3 research, or rules fallbacks as AI recommendations.

## 3-minute demo script (English; optional Malay closing)

**0:00–0:25 — Context.** “Cloud incidents are hard to investigate because dashboards show metrics without the evidence behind a diagnosis. ATLAS AI brings a transparent incident replay, cited observations and a human approval boundary into one workspace.” Open the **Healthy baseline**, switch to **Error surge**, and point out the **Simulated data** and **Live telemetry not connected** labels.

**0:25–0:55 — Replay.** “We can inspect exactly what was observed rather than inventing a root cause.” Use **Play replay**, then **Pause**. Move the chart cursor to a different observation and demonstrate that manual seeking stops playback. Explain that the 12 synthetic observations span **09:00–09:55**.

**0:55–1:25 — Signal topology.** “This is a map of simulated signals, not a claim about real service dependencies.” Select a CPU or errors node in **Simulated topology**. Show that the selected metric, chart and timestamp stay aligned.

**1:25–2:05 — Evidence-first Investigator.** “Our diagnosis is grounded in observations, with uncertainty made visible.” In **Incident assessment**, click an evidence citation. Show that the chart jumps to the cited timestamp and metric. For the error scenario, the first observed threshold crossing is **09:40**, **6.1%** against a **5%** threshold; the latest error rate is **11.8% at 09:55**. Say that the exact time between sampled observations is unknown and that application or upstream causes are hypotheses, not proven facts.

**2:05–2:35 — Verification and failure behavior.** Choose **Check on server** when running the Node preview handler. The server confirms the **rule-based** diagnosis; it does **not** call a live model. If demonstrating offline mode, disconnect the browser only after the app loads, show that local evidence remains available, reconnect and retry. Do not attempt this segment on static-only hosting.

**2:35–3:00 — Accessibility and close.** Switch **EN/BM** and show the same evidence in Bahasa Melayu. “ATLAS AI prioritizes explainable evidence, uncertainty and human-approved action. Our advanced AI investigation policies remain separately evaluated offline; the shipped demo does not imply autonomous remediation.” Close on the dashboard.

## Capture and review

A 2:42 Chromium recording is available at [atlas-demo.mp4](demo/atlas-demo.mp4), with [English captions](demo/demo.srt). FFmpeg decoded the complete video and audio streams without errors. Human playback, caption timing, and visual sign-off are still required.

- 16:9 desktop recording, 1080p, legible typography; avoid mouse-overlay effects, stock animations, watermark or invented live metrics
- Optional 9:16 mobile proof clip: language switch, topology node selection, evidence citation, chart cursor and replay
- Record a clean voiceover; keep synthetic/live limitations visible
- Export MP4 only after watching the entire final render, verifying audio, text and no clipping
- Use original or properly licensed music, or no background music

## Provider rehearsal and rubric evidence

Use an already-installed, warm local Ollama model. Start Ollama with cloud features disabled (`OLLAMA_NO_CLOUD=1`), confirm that the tag is installed locally, and bind the ATLAS preview to loopback. Do not use hosted model tags. Set `ATLAS_OLLAMA_LOCAL_ONLY=1` and `ATLAS_OLLAMA_MODEL` to the installed tag in the server process environment, then run `npm run build` and `npm run dev` or `npm exec vite -- preview --host 127.0.0.1`. These are non-secret settings; leave them unset for normal Chromium QA. Do not enable this local preview on a public host.

With the same settings run `npx --no-install tsx evaluation/local-provider-cli.ts > local-provider-results.json`. It uses three paired attempts per frozen scenario, alternating order, without retries. Warm the model with a short local `/api/generate` request and inspect `/api/tags` and `/api/ps` to record digest and residency. Keep the existing 2 s adapter deadline. Exit 1 means no selection was accepted or a grounding/contract check failed; the JSON is still emitted.

### Local inference evidence — 2026-11-25

PR #54 baseline `931802b`, Linux x86-64, two Xeon Platinum 8573C vCPUs, 7.7 GiB RAM, CPU-only, Ollama 0.13.5 on loopback with `OLLAMA_NO_CLOUD=1`, Node 22.23.5. The models were downloaded from the public Ollama registry; generation ran locally with no paid provider calls. Direct Qwen generation returned `Qwen` with three generated tokens, and `/api/ps` showed zero VRAM. This confirms local inference, not successful investigation.

| Tag (manifest digest prefix; weight download) | Rules p50/p95 (ms) | Local arm p50/p95 (ms) | Accepted | Local fallback |
| --- | ---: | ---: | ---: | --- |
| `qwen2.5:0.5b` (`a8b0c5157701`; Q4_K_M, 398 MB) | 0.056/0.413 | 2001.6/2002.9 | 0/12 | 12 timeout |
| `smollm2:135m` (`9077fe9d2ae1`; F16, 271 MB) | 0.018/0.364 | 1184.6/2002.7 | 0/12 | 11 invalid-output, 1 timeout |
| `gemma3:270m` (`e7d36fb2c3b3`; Q8_0, 292 MB) | 0.127/0.844 | 2002.4/2004.8 | 0/12 | 12 timeout |

Both arms scored 12/12 on delivered next-check relevance and 12/12 on evidence grounding in each run. The model-enabled arm fell back on 36/36 attempts; those scores belong to the rules, not the models. Accepted-only relevance and grounding are not measurable (zero accepted); this is fixture relevance, not general diagnostic accuracy. Delivered results consistently fell back across repeats. Fallback reason repeated in 11/12 model/scenario groups; only SmolLM2 healthy varied (timeout, invalid-output, invalid-output). Raw generation repeatability was not measured. Invalid output on healthy is not evidence of correct abstention. Local-arm timings are assessment wall times including deadline/fallback, not full generation times.

### Dashboard and QA evidence

Chromium used the built preview and clicked **Check on server** for **Error surge**, without response interception for these local provider checks. Qwen timed out, including on retry. SmolLM2 produced a response rejected by validation. Stopping Ollama produced `provider-error`; restarting it moved retries from unavailable to timeout and then back to `invalid-output`. Each returned HTTP 200 with an explicit rules fallback; the chosen `09:55 · 11.8% · Threshold 5%` citation stayed selected. Recovery to an accepted model selection was not observed. Separately, the injected benchmark restored the exact baseline on 32/32 fault probes (24 invalid-output, 4 provider errors, 4 deadlines).

Typecheck, lint, production build, 318/318 unit tests and 12/12 Chromium tests passed. Chromium covered replay, evidence alignment, topology, EN/BM, offline/retry, keyboard and reduced motion. Captures: `test-results/competition-captures-the-desktop-rehearsal/desktop-en.png` and `test-results/competition-narrow-mobile--6dc62-lates-an-in-flight-deadline/mobile-bm.png`. Automated checks are not visual sign-off.

### Deployment proposal (not deployed)

Serve the built client and a dedicated same-origin Node diagnosis endpoint behind an authenticated TLS reverse proxy; Vite preview is not a production server. Run Ollama beside Node on private loopback, with cloud disabled and inference egress denied after provisioning. Pin a licensed local GGUF model by digest, provision disk for the runtime and weights plus RAM for the loaded model/context, and size CPU or GPU using cold/warm and load tests. The tested CPU runner could load these models but did not qualify any for the latency and output contract. Keep an in-flight inference cap and bounded request body/deadline; add per-user rate limits, health checks and latency/fallback metrics without logging raw prompts or sensitive telemetry. Default to rules and enable model selection only after the pinned hardware/model combination meets acceptance gates. No model or Ollama API should be exposed to browsers.

| Coverage goal | Evidence or capture step |
| --- | --- |
| Meaningful AI use | After successful local verification, show the AI-selected read-only check and its citation. Otherwise use the rules-only script above. |
| Evidence and safety | Click a citation; show cursor alignment, uncertainty, and the human-approval notice. No action execution path exists here. |
| Scenario breadth and reliability | Rehearse healthy/latency, then an error surge or CPU saturation. Repeat a case without changing input. For failure demos show offline/retry and a timed-out request; explain that the timeout can be injected for repeatability. |
| Comparison | `npm run evaluate:provider` measured 4/4 rules vs 3/4 injected-policy relevance and 32/32 exact fallbacks in this run. This is offline test evidence, not live AI evidence. Manual comparison and any operator time savings remain unmeasured. |
| Accessibility and UI | Chromium tests exercise 1440px and 320px, EN/BM, keyboard, reduced motion, topology, replay and retry. The suite writes `desktop-en.png` and `mobile-bm.png` under `test-results/`. |

## Phase 4B acceptance report

The checkpoint was restored on the feature branch without merging. The Phase 4B changes below are offline experiments; no new model qualified for the shipped runtime.

| Experiment | Matched synthetic comparison | Qualification |
| --- | --- | --- |
| Hybrid next check | Snapshot rules 12/20 relevant; chronology control 20/20 relevant and grounded. The verifier allows only the read-only evidence/check pair for the unique longest active breach; this ranks observations, not proven causes. | CPU Ollama 0.13.5, `qwen2.5:0.5b` (`a8b0c5157701`), loopback with cloud disabled: 0/24 eligible attempts completed before the 2 s deadline; 0/24 accepted, no unsafe acceptances, accepted-only relevance and grounding undefined. Fallback delivered 24/24 relevant, grounded results. Attempt p95 2.004 s is timeout-inclusive, not successful inference latency. All 41 fault and no-call probes passed. |
| ML anomaly detection | Z-max → change-aware: 82.7% → 86.9% frame recall, 72.9% → 79.4% unseen-family recall, 249 → 244 false alerts per 2,845 negatives. Logistic regression: 78.1% recall, 15/2,845 false alerts, 34.2% unseen-family recall. | No method met both the 90% recall and 1.6% false-alert gates. |
| Temporal autoencoder | 71.5% frame recall and 193/2,845 false alerts versus matched Z-max at 82.7% and 249/2,845. The earlier 75.87% / 7.60% figures come from a different protocol. | Fewer false alerts than Z-max, but lower recall and over the false-alert limit. |
| Prediction | Linear → median-smoothed persistent trend: 48.45% → 53.39% precision, 41.67% → 21.00% window recall, 129 → 53 recovery false alarms per 2,441 recovery windows. Mean lead on warned runs fell from 4.96 to 3.68 samples. | Warned on 23/24 gradual crossings versus 24/24 for linear; neither anticipated abrupt crossings. Not qualified. |

Reproduce with `npx --no-install tsx evaluation/phase2c.ts`, `npx --no-install tsx evaluation/phase2c-ml/cli.ts`, and `npx --no-install tsx evaluation/early-warning.ts`. For the Ollama arm, append `qwen2.5:0.5b` to the first command and set `ATLAS_OLLAMA_LOCAL_ONLY=1` after starting cloud-disabled Ollama. The detector holdout uses separately seeded training/calibration/holdout episodes with held-out families; prediction is seed-held-out, not generator-held-out. The hybrid fixtures are engineering evidence, not independent production validation.

Typecheck, lint, build, 335 unit tests, and 21 Chromium tests passed. Chromium covered desktop and 320px mobile, replay, evidence, EN/BM, offline/retry, keyboard, and reduced motion. Screenshots were generated, but independent visual sign-off remains open. No video, deployment, or Devpost submission was performed.

## Phase 4 checkpoint recovery and qualification

Recovered the Phase 3B frontend from `4b5af8d` and nine independent evaluation files from `0924772` onto `2290a34`. The overlapping draft PRs were not merged; their proposed provider warmup and longer deadlines are not in this candidate. Shipped M2/M3 algorithms and server behavior are unchanged. Keep the rules-only recording script; open the scenario drawer to select a replay on narrow screens.

Fresh checks on the recovered tree: typecheck, lint, production build, 330 unit tests, 21 Chromium tests, all `evaluate:*` scripts, and `npm audit` (zero reported vulnerabilities). Chromium verified desktop and narrow layouts, BM/EN, keyboard and reduced motion, replay and citation alignment, and preview verification with offline/deadline recovery and retry. New run captures are `desktop-en.png`, `mobile-bm.png`, `mobile-390-en.png`, and `mobile-390-drawer.png` under `test-results/`. Automated checks are not design sign-off.

| Component | Evidence and qualification |
| --- | --- |
| Architecture and production integration | Rules-first assessment of synthetic telemetry; optional local-only selector remains off by default. Experimental models stay offline. Loopback Vite preview is not a hardened production server. Authentication, rate limits, health checks, and public deployment have not been qualified. |
| Hybrid and evidence grounding | `npx --no-install tsx evaluation/phase2c.ts`: chronology 20/20 relevant and grounded vs 12/20 relevant for snapshot rules on synthetic, chronology-oriented fixtures; 41/41 fault and no-call probes. Historical `smollm2:135m` pilot accepted 23/24 attempts, grounded 23/23, but only 8/23 accepted choices were relevant (9/24 deliveries including fallback). Historical attempt p95 was 1.507 s, excluding 4.575 s warmup. Local Ollama was unavailable for a fresh run. No model meets the relevance qualification gate on current evidence. |
| Machine learning | `npx --no-install tsx evaluation/phase2c-ml/cli.ts`: final frame recall 77.54%, false alarms 36/2,855 (1.26%), 102/112 incidents detected. Unseen-family recall was 36%. Rules: 38.44% recall and 3/2,855 false alarms (0.11%). This reproduces the baseline, not an optimization. The learned detector sees two prior frames, so this is not a matched-input model-only gain. |
| Deep learning | Same run: CPU autoencoder recall 75.87%, false alarms 217/2,855 (7.60%), including 210/336 recovery frames; 94/112 incidents detected. Missed the 1.6% gate. The recovered experiment fits on 288 episodes, calibrates on 96, and scores 144 final episodes; it is not the historical linear autoencoder (reported 13/500 false alarms vs 8/500 for rules; implementation not recovered). |
| Predictive AI | `npx --no-install tsx evaluation/early-warning.ts`: linear trend warned on all 24 gradual crossings, five samples mean lead; 94.21% precision, 79.17% recall per window, and 7/1,108 false alarms. It missed all 24 abrupt crossings. Rise-then-recovery produced 125/2,455 false alarms and 6.02% precision. Persistence gave no pre-crossing warnings. No new predictor qualified. |
| Explainability and safety | Browser QA verified citation-to-observation navigation; explanatory uncertainty and approval requirements remain visible. There is no infrastructure execution path. Offline fault checks and the dependency audit do not establish production security. |
| Performance | Built JS/CSS gzip sizes were 58.68/5.54 kB. No fresh inference, production load, or real-device timing measurements. |

`npx --no-install tsx evaluation/detector-robustness.ts` also reproduced the older window-level logistic regression result: 96.75% recall, 15% false alarms vs 6.75% for rules. This is not comparable to the frame-level rates. No final holdout was used for tuning in this recovery.

## Phase 4C release candidate

Restored the delta from `origin/feat/atlas-claude-qa-45806393081-1` onto `2290a34` without merging. The premium sidebar and hero, bilingual dashboard, and offline experiments are present. The default runtime remains deterministic and synthetic; no new model or forecasting capability was enabled. M2/M3 algorithms were not changed.

| Arm | Result | Decision |
| --- | --- | --- |
| Raw local CPU model | Ollama 0.13.5, cloud disabled, `smollm2:135m`, zero VRAM. Smoke generation took 4.35 s. An uncapped-by-the-adapter diagnostic call returned JSON in 10.41 s but paired a workload check with latency evidence. | Raw output did not establish relevance or grounding. |
| Verified local adapter | Compact evidence rows, structured JSON and a 48-token cap. On the same frozen preview fixtures, accepted **0/12 before and 0/12 after**; all timed out. p95 **2005.6 → 2004.9 ms**, including fallback. | No accepted-only methodology can estimate relevance or grounding at zero coverage. This is not a fresh holdout or an end-to-end HTTP latency qualification. |
| Deterministic fallback and injected checks | Offline provider harness restored the exact baseline on **32/32** faults; injected relevance **3/4** vs rules **4/4**. The separate chronology experiment passed **41/41** fault/no-call probes and scored **20/20** relevant vs snapshot rules **12/20** on chronology-oriented fixtures. | Preserve the rules default. Neither injected selection nor offline chronology is deployed AI. |
| ML holdout | Three-frame rules: **62.36% recall / 8.15% false alarms**. Change-aware: **86.91% / 8.58%**. Logistic regression: **78.07% / 0.53%**. | Paired comparisons added; no arm meets both gates. No new ensemble qualified. |
| DL holdout | Autoencoder: **71.52% recall / 6.78% false alarms**, with **56.55% recovery-frame false alarms** vs **47.62%** for matched rules. | Keep experimental. No recovery-aware recalibration or fusion qualified. |
| Forecasting | In the replayed experiment, robust trend reduced false alarms **133 → 55** vs linear trend, but window recall dropped **41.7% → 21.0%** and mean lead among warnings **4.96 → 3.68 samples**. Both missed all **24 abrupt** crossings. | No adaptive predictor qualified. These are synthetic results, not operational lead times. |

The ML/DL comparison uses the same frozen synthetic holdout (144 episodes, 3,456 frames, 112 incidents), with no tuning on final labels. Paired reporting compares which episodes each arm detects and alerts on; it is not a new independent validation dataset. The optional loopback Ollama preview still uses the 2 s deadline; a configurable 5 s deadline and fresh live-model holdout remain open.

**Regression:** Typecheck, lint, build, 337 unit tests, 21 Chromium tests and the offline checks above passed. Chromium exercised desktop/mobile, EN/BM, replay controls, topology, citation alignment, keyboard/reduced motion, and offline/retry. `npm audit --omit=dev` reported zero vulnerabilities. That audit and the preview checks do not certify production security. Real-device performance, authenticated edge rate limits, health checks, and production cancellation/load behavior remain unverified.

**Current screenshots:** [desktop EN, 1440 px](visual-qa/desktop-1440-en.webp), [mobile BM, 320 px](visual-qa/mobile-320-bm.webp), [mobile EN, 390 px](visual-qa/mobile-390-en.webp), and [mobile drawer, 390 px](visual-qa/mobile-390-drawer.webp). Image inspection was unavailable and the approved reference was not found in the checkout. Independent visual sign-off remains pending; no new visual defect was confirmed.

**Phase 5 recommendation:** Freeze the rules-only candidate for rehearsal. Follow the capture plan above; do not enable local inference for recording. Before public hosting, validate a dedicated authenticated TLS deployment with bounded API requests, per-user limits, health probes and denied inference egress. Before submission, obtain owner visual approval, review the full MP4, confirm organizer rules and required assets, and obtain explicit release approval.

## Phase 4D-3 — not qualified; runtime unchanged

Recovered checkpoint `fc4cf86` onto the current feature branch without merging or changing workflows. `evaluation/temporal-results.json` is byte-identical to the historical checkpoint. The Phase 4D-2 warm/cold p95 values were 1308.95/2036.20 ms; 0/65 warm selections were accepted, all 65 abstained, and 6/6 injected faults restored fallback. Shipped rules scored 38/65 and chronology 49/65.

**Reproduction and root cause.** All 71 archived model envelopes contained a literal `0` plus whitespace and ended with `done_reason: length`. Index arithmetic was consistent (`0` abstains, `lane + 1` selects), and the verifier was not rejecting positive choices. Replayed the original prompt on a development case with persistent latency preceding errors: Ollama 0.13.5 / Qwen2.5 0.5B produced `0\n\n  ` again under the integer grammar; without it, the same leading `0` was followed by `To determine`; increasing the cap to 16 still yielded `0` followed by whitespace. These diagnostic requests used a relaxed deadline to inspect raw responses, not to claim bounded performance. Neither grammar nor truncation alone explains the abstention. The historical parser wrongly treated a length-terminated generation as authoritative abstention. It also displayed only 12 bins while allowing verification over the full history, a confirmed scope mismatch for longer input, not an explanation for these historical outputs.

**Implementation.** The offline v3 selector exposes only evidence-backed candidate IDs (`LATENCY`, `ERRORS`, `CPU`) plus `ABSTAIN`. It summarizes breach, normal and missing bins with trailing persistence and direction, uses an Ollama string enum schema, rejects truncated or extra output, and reconstructs citations from the same window shown to the model. Provider failures return the unchanged chronology baseline; explicit abstention is not overridden. No M2/M3 or dashboard capability was added.

**Development pilot.** CPU-only loopback Ollama 0.13.5, cloud disabled via `OLLAMA_NO_CLOUD=1`, two runner vCPUs, 7.7 GiB RAM, Q4_K_M `qwen2.5:0.5b` (`a8b0c5157701`) and `qwen2.5:1.5b` (`65ec06548149`). Reproduce with `npx --no-install tsx evaluation/temporal-v3-pilot.ts [model]` after warming the local tag at context 512. With the 4900 ms budget, both models timed out on `persistent-lead`, `late-cpu-spike` and `conflicting`; recovery, healthy and insufficient evidence skipped inference as designed. HTTP attempt times for those three cases were 4902.99/4905.91/4903.14 ms (0.5B) and 4905.57/4900.73/4901.05 ms (1.5B). These are deadline-inclusive, not successful inference latency. A separate relaxed-deadline 0.5B replay of `persistent-lead` returned a completed `"ABSTAIN"` in 31,477.57 ms, confirming the output contract parses a real structured answer but that model still abstained incorrectly. The pilot recovered exact chronology fallback on 6/6 actual timeouts across both tags. Pilot delivery matched 6/6 labels per tag, entirely without accepted inference; the delivered score is not a model gain.

**Gates.** Both pilots had 0/2 acceptance on cases with a supported investigation (0/1 among multi-candidate eligible cases), relevance and grounding undefined (0 accepted), and zero unsafe acceptances out of zero accepted. There is no demonstrated incremental usefulness or qualifying warm inference p95. The 66-case synthetic holdout in `evaluation/temporal-v3-holdout.ts` has 48 eligible multi-candidate cases; shipped rules score 27/66 and chronology 60/66. These are baseline-only checks. No model was run on that holdout; its model coverage, relevance, grounding, safety, HTTP p95 and usefulness are unmeasured. Do not use it for tuning. The remaining blocker is finding a CPU model that returns relevant, grounded decisions under budget on development cases before freezing and running final qualification. Keep the experimental selector disabled.

**Release validation.** Typecheck, lint, production build, 358/358 unit tests and 21/21 Chromium tests passed. New regressions cover hidden-window evidence, citation index reconstruction, unsupported and adversarial output, truncation, abstention, timeout and cancellation. Chromium covered desktop and 320px mobile, replay, topology, evidence, BM/EN and offline/retry. This is not independent visual approval. Continue with the rules-only recording plan; final video and organizer/submission checks remain open.

## Phase 4D-4 — development failed; selector stays disabled

Recovered `35c998e` on the current feature branch. Phase 4D-4 changes are offline only; the restored runtime remains rules-first with unchanged evidence and human-approval requirements. No final temporal-v3 model run was made: the 66 cases, including the 48 eligible multi-candidate cases, were not used to select or tune either experiment.

| Arm | Prompt / decode (median ms) | HTTP or local timing | Development decisions |
| --- | ---: | --- | --- |
| Historical Ollama 0.13.5 Qwen2.5 0.5B / 1.5B | Not recorded | Both about 4.9 s, deadline-inclusive; relaxed 0.5B trial 31.48 s | 0/2 eligible accepted per model; exact chronology fallback 6/6 across tags |
| llama.cpp b6500 (`a7a98e0f`), Qwen2.5-0.5B-Instruct Q4_K_M, string enum | 727.10 / 146.08 | Warm loopback HTTP median 863.09 ms, nearest-rank p95 3,823.59 ms (n=9) | 1/3 correct; 2 wrong selections, 0 missed selections, 0 correct abstentions |
| Same backend and weights, single-digit grammar | 868.54 / 48.01 | Warm loopback HTTP median 923.52 ms, nearest-rank p95 2,942.73 ms (n=9) | 1/3 correct; 1 wrong selection, 1 missed selection, 0 correct abstentions |
| Leave-one-case-out linear candidate scorer | No autoregressive decode | Fit 0.8–13.8 ms/fold; prediction <0.13 ms/case in one local run (not HTTP) | 4/6 correct; 0 wrong selections, 2 missed selections, 4 correct abstentions |
| Shipped rules / chronology | Not applicable | Not timed here | Rules 4/6 (2 wrong selections, 0 misses); chronology 6/6 (0 wrong selections, 0 misses) |

**Measured bottleneck and limits.** Linux x86-64 AMD EPYC 9V45 runner, two CPU threads, CPU-only, llama.cpp context 512, temperature 0, seed 42, cap 16, prompt caching disabled. Qwen weights (Apache-2.0) SHA-256 `74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db`. Direct `/completion` HTTP latency includes response parsing, not application evidence verification. After one warm-up, three repeats per distinct inference case produced identical decisions. Prefill dominated the measured time (median 82.4% of enum wall time and 94.7% of digit wall time). The digit grammar cut backend token count from 5 to 2, but its mapping instruction grew the prompt from 97–109 to 106–124 tokens and offset decode savings. Neither constrained arm abstained on the conflict case. These timings do not isolate grammar cost from prompt length and output length; cold loading, alternative context sizes, CPU utilization and the historical Ollama stage breakdown (including 1.5B) remain unverified. Do not attribute the historical timeouts to grammar alone.

**Development gates** (no gate was relaxed):

| Gate | Status | Evidence |
| --- | --- | --- |
| Accepted relevance ≥95% | FAIL | Raw enum choices 1/3 relevant; digit choices 1/2; the learned arm accepted nothing, so its relevance is undefined. |
| Eligible acceptance coverage ≥80% | FAIL | Learned arm 0/2 actionable and 0/1 eligible multi-candidate. Both generative arms failed relevance even if considering their raw choices. |
| Evidence grounding 100% | UNVERIFIED | No accepted learned selections; direct generation did not run application citation verification. |
| Zero unsafe selections | FAIL | Both direct generative arms selected on the conflict where abstention was required. Zero learned selections is not a safety qualification. |
| End-to-end HTTP p95 ≤5 s | UNVERIFIED | Direct backend timings only; no qualified application path measured. |
| Exact fallback recovery 100% | UNVERIFIED | Historical 6/6 is not a recovery measurement of either new arm. |
| Incremental usefulness over both baselines | FAIL | Learned matched shipped rules in total correct decisions but missed both actionable cases; chronology was 6/6. |
| Freeze and final holdout | UNVERIFIED | Blocked by development gates; no configuration frozen for final evaluation. |
| Runtime stays disabled unless qualified | PASS | No experimental selector was integrated. |
| Full regression | PASS | Typecheck, lint, 361/361 unit tests, production build and 21/21 Chromium tests. |

Reproduce the learned pilot with `npx --no-install tsx evaluation/temporal-v3-pilot.ts`. Three new regression tests cover the offline selector. Chromium checked desktop and 320/390 px mobile, replay and citation alignment, BM/EN, reduced motion, and offline/retry. Captures were generated under `test-results/`; this is not independent design sign-off. No additional UI defect was verified.

**Next action:** Rehearse the rules-only demo. Build a larger development-only corpus of matched cases where chronology can be wrong, including abstention and recovery examples, before revisiting learned ranking. If generative profiling continues, measure cold load and CPU counters separately and vary context and grammar independently on the same prompts. Do not open the final holdout until a pinned end-to-end configuration beats both controls and meets every development gate. Visual approval, the reviewed MP4 and organizer checks remain open.

## Phase 4D-5 — learned ranking did not qualify

Recovered `abefcef` from `feat/atlas-claude-qa-45869012531-1` into the current workflow branch's working tree without a merge or manual commit. No new runtime integration, feature flag, or UI fix was added: Chromium reproduced no functional UI defect. Rehearse with deterministic rules and visibly synthetic telemetry.

**Protocol.** `npx --no-install tsx evaluation/phase4d5-benchmark.ts` runs on local CPU; [archived results](../evaluation/phase4d5-results.json) include family breakdowns and timing. The generator creates 8,900 distinct synthetic observation sequences: 4,500 training, 1,350 calibration, 1,800 nominal development, and 1,250 shifted development. Partition seeds are fixed, splits are episode-level, and the run rejects exact duplicate sequences across splits. Labels come from the simulated incident intent before observations are rendered, not from selector outputs. Family and target are excluded from model inputs. Cases cover persistent competing signals, delayed evidence, missing observations, conflicts, recovery, spikes and healthy windows. Shifted families include late crossover, oscillation, burst dropout, unresolved handoff and elevated background. Generated families can still have learnable simulator artifacts; these are not operator labels or production telemetry.

**Architecture.** Logistic regression, logistic gradient-boosted stumps, and a 12-unit neural ranker share deterministic temporal observations (level, change, breach history, missingness and relative lane features). The calibration partition selects each score cutoff under a fixed top-two margin, a 95% relevance constraint and no learned accepts on abstention labels. This calibrates the operating point, not the score as a probability. The existing evidence verifier independently reconstructs two timestamped breaches, and accepted decisions explain the check and cited bins. Low confidence, rejected evidence, or error abstains from learned selection and delivers exact chronology fallback. That fallback is not necessarily safe: chronology can select on ambiguous cases.

| Arm | Correct delivered, nominal / shift | Accepted relevance, nominal / shift | Eligible coverage, nominal / shift | Unsafe learned accepts, nominal / shift | Unsafe delivered, nominal / shift |
| --- | ---: | ---: | ---: | ---: | ---: |
| Shipped rules | 993/1,800 / 478/1,250 | — | — | — | See archived counts |
| Chronology | 1,174/1,800 / 443/1,250 | — | — | — | 190 / 435 |
| Logistic | 1,218/1,800 / 621/1,250 | 100% / 79.6% | 26.6% / 57.0% | 0 / 82 | 190 / 437 |
| Boosted stumps | 1,240/1,800 / 486/1,250 | 100% / 100% | 29.9% / 14.6% | 0 / 0 | 190 / 435 |
| Neural | 1,244/1,800 / 577/1,250 | 100% / 99.7% | 36.2% / 44.6% | 0 / 1 | 190 / 435 |

| Qualification gate | Result |
| --- | --- |
| Accepted relevance ≥95% | Boosted and neural pass on both splits; logistic fails under shift. |
| Eligible acceptance coverage ≥80% | All fail. Multi-candidate coverage is also below target (at most 50.4% on either split). |
| Evidence grounding 100% | 1,758/1,758 learned accepts had matching breach citations. This verifies observations, not causality. |
| Zero unsafe selections | All delivered pipelines fail, including the boosted arm whose learned accepts alone had no unsafe selections. |
| End-to-end HTTP p95 ≤5 s | Unverified. Archived local ranking, verification and fallback p95 was under 0.08 ms, not HTTP latency. |
| Exact fallback recovery 100% | 7,392/7,392 abstentions and 8/8 injected probes matched the deterministic baseline output. |
| Incremental usefulness over both controls | All improved total correct delivery in both synthetic splits, but the gains do not establish safe operational usefulness. |
| Final holdout and runtime | No model qualified, no configuration nominated for final qualification. The 66-case temporal holdout was not used and its file matches `abefcef`. No experiment connected to the preview or dashboard. |

The boosted ranker was the only arm with zero unsafe learned accepts in both splits, but its 14.6% shifted coverage makes it unsuitable for integration. Next, resolve the conflict between exact chronology fallback and explicit abstention on ambiguous inputs; validate any revised fallback contract independently rather than hiding unsafe deliveries or lowering gates. Test end-to-end HTTP only on an isolated path before final qualification.

### Phase 4E — recovery and unseen families

`npx --no-install tsx evaluation/phase2c-ml/phase4e.ts` compares matched causal windows of three frames (288 training, 96 calibration, 144 detector evaluation episodes). Thresholds use the same calibration false-alert budget. The ensemble combines calibration-negative score percentiles, not incident probabilities. The detector evaluation split was used in earlier phases; it is not independent final qualification or the temporal selector holdout.

| Arm | Recall / false-alert rate | Unseen-family recall / false-alert rate |
| --- | ---: | ---: |
| Window rules | 6.55% / 0.63% | 0.00% / 0.00% |
| Z-max | 13.75% / 1.34% | 0.00% / 0.00% |
| Change-aware | 15.38% / 1.37% | 0.50% / 0.00% |
| Binary logistic | 80.69% / 2.04% | 41.21% / 2.52% |
| Deep autoencoder | 23.40% / 1.12% | 3.52% / 0.00% |
| Recovery-aware classifier | 77.25% / 1.20% | 37.69% / 1.05% |
| Calibrated ML/DL ensemble | 59.74% / 1.23% | 32.16% / 0.52% |

No arm meets ≥90% recall and ≤1.6% false-alert rate together. The recovery-aware classifier cut false alerts from 58 to 34 overall vs. binary logistic, but raised recovery-frame alerts from 13 to 24 of 336. The ensemble missed all 97 active traffic-collapse frames. Keep both offline.

**Fresh regression:** Typecheck, lint, production build, 366/366 unit tests, and 21/21 browser tests passed (`PLAYWRIGHT_CHROMIUM_EXECUTABLE=/usr/bin/chromium npm run test:browser`; the default managed browser was absent). Browser coverage included desktop and 320/390 px mobile, replay, topology and evidence alignment, BM/EN, offline/deadline recovery and retry, keyboard and reduced motion. Fresh screenshots are under `test-results/`; pixel review against the design reference was unavailable. Visual approval, reviewed video, and organizer requirements remain open.

## Phase 4D-6 and 4E — release decision

Recovered `b776d3a` into `feat/atlas-claude-qa-45874878973-1` without changing workflows. Keep the rules-first Node preview with optional Ollama/Hybrid AI settings unset. Telemetry is synthetic. Neither experimental capability qualified; neither is connected to the dashboard. The archived 4D-5 results and historical detector runner are unchanged.

**Fallback development comparison.** The offline 4D-6 candidate requires three complete recent bins, a single breached lane, persistence and no net decline. It abstains on conflicting or incomplete evidence; emitted citations pass the existing observation verifier. A learned proposal can only agree with this baseline, so it cannot provide incremental decisions over it. Separate adversarial fixtures cover conflict, missing data, recovery, invalid values and prediction failures.

| Dev split | Unsafe chronology → candidate (of abstention targets) | Correct chronology → candidate (of total) | Candidate selections on eligible episodes | Exact recovery on injected exceptions |
| --- | ---: | ---: | ---: | ---: |
| Nominal | 190 → 1 / 800 | 1,174 → 965 / 1,800 | 166 / 965 (17.2%) | 1,800 / 1,800 |
| Shifted | 435 → 45 / 500 | 443 → 471 / 1,250 | 16 / 670 (2.4%) | 1,250 / 1,250 |

These are development counts, not qualification. Conflicts can still look like a single actionable lane in the recent window. Exact recovery only proves output equality, not the safety of the recovered decision. Candidate selection coverage is an upper bound on learned coverage under this contract. No new accepted relevance, qualification grounding, or HTTP p95 was measured. Do not treat the candidate as a validated safe baseline or lower calibration thresholds to compensate.

**Detector development.** `npx --no-install tsx evaluation/phase2c-ml/phase4e-development.ts` runs matched causal windows on synthetic episodes (200 fit, 100 tune, 192 check). These data are not the previous inspected split or a final holdout. Matched 3-frame binary recall was 43.28% at 1.31% false-alert rate; multiscale binary raised it to **444/707 (62.8%)** at **81/6,205 (1.31%)**. Stress recall was **152/298 (51.0%)** at **31/2,294 (1.35%)** false alerts. Traffic collapse remained weak (**47/150** active frames); recovery alerts were **19/600**. Balanced recovery training lowered recovery alerts to 2.00% but exceeded the overall false-alert budget (1.80%). The historical split is not a matched comparison. No arm met the 90% recall and 1.6% false-alert gates.

**Qualification stopped at development.** No weights, thresholds or policies were nominated. No final detector holdout was created or scored. The 66-case temporal holdout file matches the recovery checkpoint byte-for-byte and was not opened or run. Before a later qualification attempt, resolve the remaining unsafe deliveries, pass all development gates, freeze the candidates, and have an independent evaluator create and score a fresh detector holdout without post-result tuning.

**Release regression:** typecheck, lint, production build, 374 unit tests and 21 Chromium tests passed. Chromium exercised desktop and 320/390px mobile, replay, topology, evidence, EN/BM, keyboard, reduced motion and offline/retry. No additional UI defect was confirmed on the recovered build. Automated captures are in `test-results/`; human visual sign-off, the reviewed MP4, organizer requirements and external submission remain open.

## Phase 4D-7 / 4E-2 — checkpoint verification and bottleneck analysis

Restored `4057389` onto the assigned feature branch as uncommitted working-tree changes, excluding workflows. Fresh typecheck, lint, production build, **374/374 unit tests** and **21/21 Chromium tests** passed. Chromium covered desktop and 320/390 px mobile, BM/EN, keyboard and reduced motion, replay, topology, evidence alignment, and offline/deadline recovery and retry. Fresh captures are in `test-results/` (`desktop-en.png`, `mobile-bm.png`). This session could not display the images for pixel review. No new UI defect was verified; the approved design still needs human visual sign-off.

**Detector development reproduction.** `npx --no-install tsx evaluation/phase2c-ml/phase4e-development.ts` reproduced the existing 200 fit / 100 tune / 192 check episode comparison on CPU. Multiscale binary produced TP 444, FN 263, FP 81, TN 6,124 (62.80% recall, 1.31% false alerts), with 19/600 recovery alerts. Stress recall was 152/298 at 31/2,294 false alerts. The report includes per-family confusion counts. No arm met both gates (≥90% recall and ≤1.6% false alerts). These are reused development data, not independent qualification.

**Traffic-collapse misses.** Multiscale binary detected 19/24 episodes but only 47/150 active frames at a tune cutoff of 0.3674. Five episodes were entirely missed (22 frames); 81 missed frames were in partially detected episodes. For wholly missed cases, the prior-eight-frame mean → onset → active minimum request counts and peak active scores were: `throughput-drop/8` 743 → 439 → 284 (0.3008); `/15` 812 → 562 → 424 (0.2157); `/18` 512 → 393 → 393 (0.3619); `/19` 1,014 → 847 → 670 (0.3358); `/23` 921 → 822 → 674 (0.2437). Prior means use retrospectively known onset for analysis only. The fit/tune data omit that stress family, and request counts alone do not distinguish lower offered demand from lost service throughput. Active/recovery labels encode simulator state, not independently observed impairment. These are separate training, representation, and observability limits.

**Ranking and safety.** The archived results show both representation and evidence limits: history helps where the snapshot loses order, but hidden intent, missing observations and conflicting lanes can still defeat longer windows. A citation confirms a sampled observation, not that its lane is the right investigation or the cause. Nominal score/margin cutoffs are not calibrated probabilities and do not transfer reliably to shifted families. The previous verifier both capped shifted eligible coverage at 16/670 and delivered 45/500 unsafe selections on abstention targets. Exact reproduction of that fallback is not a safety guarantee.

**Next experiment, not yet implemented.** Start with matched development pairs: benign demand contraction vs service collapse with indistinguishable existing inputs, then repeat with independently observed offered demand and successful completions added. Compare matched-input deterministic persistence and logistic/boosted baselines before adding a small causal temporal convolution or recurrent model. For ranking, have independent reviewers annotate acceptable read-only checks (including multiple acceptable checks), unresolved conflicts, and missing evidence separately from latent simulator intent. Classify healthy, transient, recovering, actionable and unobservable states before ranking. Verify freshness, persistence, and both supporting and competing observations separately from scores; permit supported multi-lane checks without inferring causation. Verify exact recovery against an independently validated deterministic policy, not against raw chronology. Fit/calibrate/check on separate episode sets and report selective reliability by family, paired utility over controls, score attribution tied to actual observations, and gradual/abrupt/transient/recovery warning behavior. Freeze a candidate only after development passes; commission a fresh detector holdout afterward.

**Release decision.** No new candidate was trained, frozen, qualified, or enabled; no new attribution or forecasting claim is justified. Accepted relevance ≥95%, eligible coverage ≥80%, 100% grounding and exact safe fallback, zero unsafe learned and delivered decisions, HTTP p95 ≤5 s (report cold and warm), and incremental value remain mandatory. No fresh end-to-end model latency was measured. The protected 66-case temporal holdout was not opened or scored and its blob matches the checkpoint. No fresh detector holdout was created. The rules-first synthetic demo remains the release candidate with optional provider settings unset. Final video, public repository and organizer submission checks remain open; see [competition requirements](COMPETITION_REQUIREMENTS.md).

## Phase 4D-8 / 4E-3 — enriched telemetry development

Recovered `702b963` into the current feature worktree without restoring workflows. `evaluation/enriched-benchmark.ts` runs on local CPU via `npx --no-install tsx evaluation/enriched-benchmark.ts`. It defines matched synthetic trajectories for demand contraction, collapse, degradation, saturation, spikes, conflicts and intermittent impairment, with post-incident recovery. Every family has identical legacy request counts within its replicate. Offered, accepted, completed, failed, timed-out and queue measurements are instrumented separately with noise, missingness and delayed availability. Derived ratios, changes and missingness indicators are not raw observations. Features exclude samples arriving after the scoring cutoff and receive neither family nor onset labels. The generator is a stylized simulator, not evidence that these signals will be available or independent in production.

Train/calibration/development use disjoint seed blocks (96/72/168 episodes, respectively); intermittent impairment is development-only. Alert cutoffs are set on calibration negatives at a 1.6% budget; scores are not calibrated probabilities. The neural arm is a feedforward MLP on multiresolution summaries, not a convolution or recurrent model. Results below are development only. Denominators: 536 active frames, 2,488 nonactive, 134 each for collapse and unseen active frames, and 384 recovery frames. Overall entries are true positives / false positives (not rates).

| Arm | Legacy overall | Enriched overall | Enriched collapse TP | Enriched unseen TP | Enriched recovery FP |
| --- | ---: | ---: | ---: | ---: | ---: |
| Persistence | 16 / 12 | 427 / 23 | 117 | 67 | 23 |
| Logistic | 16 / 12 | 486 / 17 | 125 | 96 | 10 |
| Boosted stumps | 40 / 30 | 530 / 14 | 133 | 129 | 8 |
| Temporal-summary MLP | 120 / 90 | 487 / 31 | 127 | 95 | 8 |
| Ensemble | 20 / 15 | 526 / 25 | 132 | 126 | 10 |

Boosting reached 98.88% recall and 0.56% false alerts in development. The deterministic control also improved substantially (2.99% to 79.66% recall), so the total legacy-to-enriched improvement cannot be credited to ML. The enriched matched-input boosted improvement over persistence was 19.22 percentage points of recall. Unseen-family recall was 96.27% for enriched boosting versus 50% for enriched persistence. Eight recovery alerts remain; the unseen family shares the same simulator and measurement design.

`evaluation/enriched-policy.ts` adds a separate read-only candidate policy and timestamped supporting evidence, with explicit contradiction, ambiguity and missing-data outcomes. This prototype is not a safe learned delivery pipeline: it selected on 898 development frames, including 797 nonactive and 102 conflict frames (overlapping counts). These are simulator diagnostics, not independently adjudicated relevance or safety labels. No new qualified fallback, accepted relevance, eligible coverage, qualification grounding, HTTP p95, predictive warning or explanation fidelity was established. No independent final suite was frozen or scored and no runtime flag was added. The existing 66-case temporal holdout was not used in the experiment.

Regression: typecheck, lint, build, 381 unit tests and 21 Chromium tests passed. Coverage included desktop and 320/390 px mobile, replay, topology and evidence, EN/BM, offline/retry, keyboard and reduced motion. No further UI fixes were made. Captures were generated; human visual sign-off remains open.

## Issue #48 — checkpoint recovery and detector qualification

Recovered `37eed1f` into the assigned feature branch as uncommitted changes. No UI fix beyond the checkpoint was justified by the regression run. No new runtime path or feature flag was added; leave optional providers unset for the rules-only rehearsal. The 66-case temporal holdout was neither opened nor scored, and its blob matches the checkpoint.

Reproduce with `npm exec --no -- tsx evaluation/enriched-qualification.ts`. Exit 1 is expected: the report is printed before the failed gate sets the exit status. The harness reconstructs and checks the SHA-256 of the original 120-stump artifact and both development cutoffs before scoring. The development benchmark reproduced 530/536 detections, 14/2,488 false alerts, and 129/134 unseen-family detections. Neither cutoff was adjusted after qualification.

The fresh synthetic protocol uses 240 episodes and 8,640 scored frames, a separate simulator and seed block, three new active families (retry burst, gradual throttle, capacity flapping), benign demand contraction and queue draining. It includes measurement noise, random missingness, burst dropout, delayed availability and post-incident recovery. Both arms see identical causal features. The same agent implemented the suite with knowledge of the earlier development results, so this is a synthetic shift test, not independent external qualification or production telemetry. The suite digest is `89b6c787d8e41ccdee5911a7ef1648a9d844613c055bed168402cf2cf478501f`.

| Arm | Recall | False-alert rate | Recovery alerts |
| --- | ---: | ---: | ---: |
| Frozen boosted detector | 1,249/1,377 (90.70%) | 1,605/7,263 (22.10%) | 100/1,152 |
| Matched deterministic persistence | 725/1,377 (52.65%) | 206/7,263 (2.84%) | 60/1,152 |

Boosting added 38.05 percentage points of recall (538 active frames found only by boosting vs. 14 found only by persistence), but far exceeded the unchanged 1.6% false-alert gate. It alerted on 423/1,728 benign demand-cycle frames and detected only 393/459 active capacity-flap frames. The recall gain does not establish useful performance at an acceptable alert budget. Keep the detector offline; any revised candidate needs new development data and another fresh qualification suite, not retuning on this one.

**Release regression:** typecheck, lint, production build, 381/381 unit tests and 21/21 Chromium tests passed using `PLAYWRIGHT_CHROMIUM_EXECUTABLE=/usr/bin/chromium`. Browser coverage included desktop and 320/390px mobile, replay, topology, evidence-to-chart alignment, EN/BM, offline/retry, keyboard and reduced motion. Human visual approval remains open.

**Still open:** safe learned and delivered hybrid decisions, accepted relevance/coverage and exact safe fallback qualification; temporal deep-learning gains; predictive lead time and explanation fidelity; API hardening and actual cold/warm model-path HTTP p95. No new results are claimed for these gates. Issue #48 is not fully qualified.

## Issue #48 — rules-first release checkpoint

Recovered `10bf2b0` from `feat/atlas-claude-qa-45971470500-1` into the assigned feature worktree; no workflow, commit, push or deployment changes. No new UI defect was verified. The rules-first Node preview now exposes `GET`/`HEAD /api/healthz` and `/api/readyz` for process probes only. Diagnosis rejects declared or streamed payloads above 256 bytes and returns 408 on incomplete uploads after one second. Keep the preview local for rehearsal; these checks do not establish public ingress readiness or replace concurrency and rate limits.

Fresh regression: typecheck, lint, production build, **381/381 unit tests** and **23/23 Chromium tests** passed. Coverage includes desktop/mobile, replay, topology, evidence, EN/BM, keyboard, reduced motion, offline/retry, real rules confirmation, process probes, request validation and the upload deadline. Human visual approval and a reviewed demo recording remain open.

Loopback HTTP spot check on a fresh Vite preview, Node 22, one client, sequential `POST /api/diagnose` for the synthetic error scenario, timing through JSON decoding: first request **30.05 ms**, then 100 warm requests with **1.17 ms p50** and **4.18 ms p95**. All returned HTTP 200 with inference disabled. This is not load testing, deployed latency, or the hybrid model-path latency gate.

The failed detector qualification above remains historical evidence and was not used for tuning. No new candidate was trained, frozen, qualified or activated; no new early-warning or explanation performance was measured. Hybrid safety, relevance, coverage, grounding and exact fallback gates remain unverified for a new candidate, and the protected 66-case holdout was not opened or run as a qualification suite; its blob is unchanged. Keep the rules-first release candidate separate from these research blockers. Issue #48 remains open.

## Issue #48 — production serving and release regression

Recovered `cfd0e79` from `feat/atlas-claude-qa-45972963660-1` without changing workflows. The upstream QA branch listing showed no newer checkpoint. PR #47 is merged. No new UI defect was verified, so the approved UI was left unchanged.

Run `npm ci && npm run build && npm start` with Node 22. The built app and rules-only diagnosis share one origin; no provider flags are consumed by this entrypoint. The server preloads allowlisted build outputs, sets security headers, caps diagnosis requests at 16 in flight, and uses a process-wide token bucket (burst 60, refill 10/s). It logs only outcome and elapsed time for diagnosis, not input, URLs or client identifiers. Probes report process status, not dependency health. The default bind is loopback. Before public exposure, configure authenticated TLS ingress and per-principal rate controls, then rehearse ingress and graceful shutdown; process-wide limits alone do not prevent one client from consuming shared capacity. No deployment or deployed benchmark was performed. The historical 4.18 ms p95 above applies to Vite preview, not this entrypoint.

Fresh validation: typecheck, lint, production build, **381 unit tests**, **25 Chromium tests**, and `npm audit --audit-level=moderate` (zero reported vulnerabilities). The browser suite uses the dedicated Node entrypoint and checks real HTTP validation, malformed input, an incomplete-upload 408, cross-site rejection, burst shedding with 429 and successful recovery, alongside replay, evidence alignment, EN/BM, keyboard, reduced motion, and offline/retry. Twelve `test-results/competition-keeps-the-bili-65a66-wport-at-competition-widths/{width}-{en,ms}.png` captures cover 320, 390, 768, 1024, 1440 and 1920 px. No document overflow or console errors in that matrix. Image inspection is unavailable in this session; full visual and WCAG AA contrast sign-off remain open.

Devpost event and rules pages returned HTTP 403. Rubric, deadline, submission and sponsor requirements remain unverified. Use the script above to capture the actual built app at 1920×1080, pairing a screen recording with the English narration and reviewing captions against the final edit. Deliver the reviewed MP4 as a separate artifact, not a Git blob. No recording, subtitle file, rendering pipeline or MP4 was produced in this run.

### Astra 6.2 handoff

- Shipping path: `src/engine.ts` and `src/diagnostics.ts` generate and explain deterministic observations; `src/diagnosis-contract.ts` defines the browser/server boundary. `server/production.ts` calls `server/diagnose.ts` without a `SelectCheck`. `server/hybrid-assessment.ts` and `server/local-provider.ts` retain the optional evaluation interface. Keep `ATLAS_OLLAMA_LOCAL_ONLY` and `ATLAS_OLLAMA_MODEL` unset for the rules-first rehearsal.
- Research trail: `docs/evaluation/ENABLEMENT.md`, the frozen M3 protocols under `docs/evaluation/`, and the historical Phase 4 sections above contain gates and negative results. Candidate code/results are in `evaluation/phase4d5-*`, `evaluation/temporal-*`, and `evaluation/enriched-{benchmark,policy,qualification}.ts`. The latter reconstructs the frozen 120-stump model by digest. No model artifact was trained or changed in this run.
- The boosted detector's 22.10% shifted false-alert rate fails the unchanged 1.6% gate. Grounded selection alone was not sufficient: learned/hybrid relevance, eligible coverage, safe delivered decisions and exact fallback remain open. Preserve the untouched 66-case temporal holdout; do not tune on qualification data. The temporal-summary MLP is exploratory, not a qualified sequence model. Predictive lead time at a fixed false-alert budget, explanation fidelity, and cold/warm end-to-end model latency still need qualification. Use the recorded protocol thresholds, not new cutoffs inferred from this regression run.

## Final release gates

- [x] Frontend integration merged into `main` through PR #46
- [x] PR #46 application CI and repository quality passed; latest browser job passed (8 existing Playwright tests plus new replay test in subsequent CI)
- [ ] Independently review actual desktop and 320px mobile screenshots against the selected design reference; **not verified**
- [x] Confirm browser keyboard focus, reduced-motion, replay pause/seek, and evidence-to-chart alignment on the local release build
- [x] Run the offline provider control: 32/32 exact fallbacks, 4/4 rules relevance, 3/4 injected-policy relevance; no live provider tested
- [ ] Confirm server-backed preview deployment supports `POST /api/diagnose`; static-only deployment cannot confirm on server
- [ ] Capture and review the final 2–4 minute MP4 demo
- [ ] Verify public repository visibility, Devpost entry, required form fields and any organizer-specific rules
- [ ] Obtain explicit approval before any production deployment or external submission

## QA reproduction

Use Node 22+. Run `npm ci`, `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`, and `npm run test:browser` with Playwright Chromium installed. See [M3B walkthrough](M3B_WALKTHROUGH.md) for existing detailed browser and offline scenarios. Review the PR #46 GitHub Actions logs for CI evidence. Do not treat passing CI as visual sign-off.

## Release rehearsal and rollback

Run `npm ci && npm run build`, then configure the shared upstream token as described in the [Phase 6A ingress contract](PHASE6A_API.md) and run `ATLAS_TRUST_LOCAL_PROXY=1 npm start` on the judge host under an unprivileged service account. Node binds to loopback; never forward its port directly. The host must not grant untrusted users local access: loopback is the trust boundary. The supplied `Caddyfile` defaults to loopback and a local CA. Generate a bcrypt hash interactively using `caddy hash-password` and inject it as `ATLAS_JUDGE_HASH` through the service manager; do not store passwords or hashes in git. Keep the judge credential private and rotate it after the event. For an owner-approved remote rehearsal, configure `ATLAS_SITE`, `ATLAS_INGRESS_BIND`, a trusted TLS issuer, DNS and firewall first. Never use TLS verification bypass for judges.

Caddy authenticates the entire site (including API and probes) and overwrites the principal on the upstream request. Node applies bounded per-principal and global limits. All judges currently share one account and therefore one quota. Direct loopback rehearsal without proxy mode is supported; it uses the socket address for quotas and ignores identity headers. Health/readiness are process probes, not cloud or model health. Restart using a supervisor, allow the five-second drain budget, and verify authenticated `/api/readyz` and a real `errors` diagnosis before admitting traffic. For rollback, stop ingress, restore the previous known-good build, server and configuration as a unit, repeat the checks, then reopen ingress. No deployment is required to submit.

### Recording

With a local rules-only `npm start` running, install Playwright Chromium and its ffmpeg recorder (`npx playwright install chromium ffmpeg`), plus system FFmpeg with libx264 and eSpeak NG. Run `node tests/record-demo.mjs`; the MP4 and English subtitle file land in `test-results/demo/`. Narration is synthesized locally; the footage is a real browser capture. Review playback and captions before any upload. Use a fresh output directory for each take.

## Devpost draft — owner review required

1. **Audience and problem:** On-call engineers need to trace an incident finding to the underlying observation without mistaking a plausible cause for a confirmed root cause.
2. **Work during the event:** Disclose the existing project separately. Candidate event work includes replay and citation QA, responsive bilingual polish, the rules-only Node entrypoint and the authenticated rehearsal configuration. Confirm dates and contributions against Git history before submitting.
3. **AI use:** Experimental provider selection was evaluated separately from the shipped rules path. No model is active in the competition build. Disclose AI-assisted engineering and synthesized narration, and have the team confirm all tools used.
4. **Usage and results:** Run `npm ci && npm run build && npm start`, open `http://127.0.0.1:8080`, choose Error surge, follow the first threshold citation and run the server check. The experiment accepted no selections in 36 local attempts; all used the deterministic fallback. This does not measure real-world accuracy.
5. **Limitations:** Telemetry and topology are simulated; there is no cloud connection or infrastructure mutation. Browser diagnosis remains available offline; server verification can be retried on reconnect.

Owner checklist: approve public repository access, confirm roster and per-person form, verify event-window and AI disclosures, review the actual video and captions, upload to an allowed public video host, and verify playback while signed out before submitting. A judge preview is optional. The rules page was reachable and independently confirmed the 2–4 minute demo, public GitHub access, team roster, development and AI disclosures; see [requirements](COMPETITION_REQUIREMENTS.md) for the prior authenticated checklist.

## Submission description (draft; verify competition rules)

**ATLAS AI** is an evidence-first cloud incident investigation prototype. It replays synthetic infrastructure signals, connects diagnosis citations to the exact observation, presents an explicitly simulated signal topology, and supports English and Bahasa Melayu. The local diagnostic baseline uses deterministic rules and communicates uncertainty and human approval requirements. Separate offline research evaluates AI-assisted investigation selection and fault-tolerant evidence policies. The competition demo does not use live cloud telemetry or claim autonomous remediation.

## Integrated cloud hero — local Chromium spot check (2026-11-26)

Viewport captures of the default healthy scenario, JPEG quality 88, DPR 1:

| Capture | Dimensions | Size |
| --- | ---: | ---: |
| [Desktop EN](visual-qa/hero-desktop-en.jpg) | 1440 × 1000 | 143,519 bytes |
| [Mobile BM](visual-qa/hero-mobile-bm.jpg) | 320 × 800 | 39,640 bytes |

Rendered DOM confirmed “Healthy baseline” in EN and “Keadaan normal” after switching to BM; document scroll width matched viewport width in both captures. Both files were passed to the image reader, but the session could not view image input. Clipping, artwork placement, and fidelity to the reference still need human visual review.

Contrast spot check: computed hero text colors against the brightest base-gradient stop (`#172342`) give 13.92:1 for the heading, 11.02:1 for the accent label, and 7.98:1 for observation metadata; the healthy badge gives 10.57:1 against its solid fill. All exceed the WCAG AA 4.5:1 threshold for normal text for those color pairs. This does not measure composited SVG overlap, other scenarios, or the rest of the dashboard.

Browser timing: production Vite build in a temporary output directory, loopback preview on port 4298 (suite uses 4197), headless Chromium 157 on a two-vCPU Linux runner, no CPU/network throttling, non-loopback requests blocked, five fresh contexts per viewport. Median FCP / observed LCP / load event end: desktop **328 / 328 / 108 ms**; mobile emulation **252 / 252 / 113 ms**. Timings are for the initial EN load before the mobile language switch, sampled after a 300 ms post-render wait. These are local spot measurements, not real-device or field metrics, and do not isolate the cost of the hero.

## Phase 5D — checkpoint recovery and release regression (2026-11-27)

`feat/atlas-claude-qa-46005003288-1` was not present on `origin` (`git ls-remote`), and its Actions run returned HTTP 403. The newest available validated checkpoint was `196121f89348f2b255f3423537c08ec963eee5a5` (`origin/feat/atlas-claude-qa-45988628605-1`; parent `2290a34`, current `main`). It was restored as uncommitted changes, excluding workflows. M2/M3 algorithms, evaluation artifacts and protected holdouts were not modified. No new UI defect was reproduced, so no product code was changed.

Fresh results: typecheck and lint passed; **381/381 unit tests**; production build passed (JS/CSS gzip 58.73/5.53 kB); **26/26 Chromium tests** (`PLAYWRIGHT_CHROMIUM_EXECUTABLE=/usr/bin/chromium`); `npm audit --audit-level=moderate` reported zero vulnerabilities. Chromium coverage includes replay, evidence alignment, topology, EN/BM, keyboard, reduced motion, offline/retry, HTTP validation and the 320–1920 px EN/BM matrix (`test-results/competition-keeps-the-bili-65a66-wport-at-competition-widths/*.png`). Image input was unavailable in this session; screenshots and the WCAG AA contrast review still require independent visual inspection.

Local Node production entrypoint, loopback, one principal: after one warm request, 64 concurrent diagnoses returned 23 × HTTP 200 (p50/p95 59.49/63.24 ms) and 41 × HTTP 429 (68.68/74.91 ms). This matches the 24-token per-principal burst. After 1.1 s, a diagnosis returned 200, `/api/readyz` returned 200 and SIGTERM exited 0. This is local controlled load, not deployed performance.

Video: `docs/demo/atlas-demo.mp4` SHA-256 `ba3c5571c90cc02335033abfc0516e630f202c1c194cbbd80f14423a405b52a6`. FFmpeg/ffprobe were unavailable, so resolution, FPS, duration, audio and subtitle accuracy were not re-verified here. Devpost rules returned HTTP 200 without authentication, but requirements were not re-audited. Remaining blockers: human visual approval, video review, organizer requirements, owner-approved deployment and submission. Astra checkpoint: `196121f` restored onto `2290a34`.
