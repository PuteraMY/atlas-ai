# ATLAS AI — competition demo and final QA handoff

Status: **production deployment and final submission are not verified**. All dashboard telemetry is synthetic. The Node preview can optionally use a local Ollama model to select a read-only next check; the default is rules-only. Local CPU inference was exercised with Ollama, but no tested model delivered an accepted selection within the existing deadline. Use the rules-only recording script. Do not present injected controls, offline M3 research, or rules fallbacks as AI recommendations.

## 3-minute demo script (English; optional Malay closing)

**0:00–0:25 — Context.** “Cloud incidents are hard to investigate because dashboards show metrics without the evidence behind a diagnosis. ATLAS AI brings a transparent incident replay, cited observations and a human approval boundary into one workspace.” Open the **Healthy baseline**, switch to **Error surge**, and point out the **Simulated data** and **Live telemetry not connected** labels.

**0:25–0:55 — Replay.** “We can inspect exactly what was observed rather than inventing a root cause.” Use **Play replay**, then **Pause**. Move the chart cursor to a different observation and demonstrate that manual seeking stops playback. Explain that the 12 synthetic observations span **09:00–09:55**.

**0:55–1:25 — Signal topology.** “This is a map of simulated signals, not a claim about real service dependencies.” Select a CPU or errors node in **Simulated topology**. Show that the selected metric, chart and timestamp stay aligned.

**1:25–2:05 — Evidence-first Investigator.** “Our diagnosis is grounded in observations, with uncertainty made visible.” In **Incident assessment**, click an evidence citation. Show that the chart jumps to the cited timestamp and metric. For the error scenario, the first observed threshold crossing is **09:40**, **6.1%** against a **5%** threshold; the latest error rate is **11.8% at 09:55**. Say that the exact time between sampled observations is unknown and that application or upstream causes are hypotheses, not proven facts.

**2:05–2:35 — Verification and failure behavior.** Choose **Check on server** when running the Node preview handler. The server confirms the **rule-based** diagnosis; it does **not** call a live model. If demonstrating offline mode, disconnect the browser only after the app loads, show that local evidence remains available, reconnect and retry. Do not attempt this segment on static-only hosting.

**2:35–3:00 — Accessibility and close.** Switch **EN/BM** and show the same evidence in Bahasa Melayu. “ATLAS AI prioritizes explainable evidence, uncertainty and human-approved action. Our advanced AI investigation policies remain separately evaluated offline; the shipped demo does not imply autonomous remediation.” Close on the dashboard.

## Capture plan (not yet recorded)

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

## Phase 2C qualification — 2026-11-26

Reconciled checkpoint `aa7161b` against `main` (`2290a34`) and the open draft PRs. Recovered the Liquid Glass sidebar, accessible mobile drawer, replay end/reset fixes and benchmark sources. Did not import draft runtime changes (warmup, schema output, extended deadlines) or change the M2/M3 algorithms. Keep the rules-only recording script. On narrow screens open the scenario menu before selecting a replay.

Typecheck, lint, production build, **326 unit tests** and **17 Chromium tests** passed. Chromium covered replay, evidence and topology alignment, EN/BM, keyboard focus, reduced motion, and offline/deadline recovery with retry on the loopback Node preview. Captures under `test-results/`: `desktop-en.png` (1440px), `mobile-bm.png` (320px), `mobile-390-en.png`, and `mobile-390-drawer.png`. Browser assertions checked page overflow; the PNGs could not be visually inspected in this session. Design sign-off is pending.

### Investigation selection

The frozen M3D rerun reproduced **20/32 primary matches and 32/32 grounding** per arm, and **65/65 fault recoveries**. Snapshot-only selectors cannot distinguish the six matched pairs with identical terminal evidence but opposite temporal priorities. The current contract also cannot explicitly abstain on the ambiguous cases.

On 20 fresh synthetic windows, offline chronology matched **20/20** vs **12/20** for snapshot rules, grounded **20/20**, and passed **41/41** fault and no-call probes. The authored rubric favors chronology and was not independently adjudicated. In a real CPU-only Ollama 0.13.5 run with `smollm2:135m`, the offline hybrid accepted **23/24** attempts and grounded **23/23** accepted outputs, but only **8/23** accepted outputs were relevant. One timeout restored chronology, yielding **9/24** relevant deliveries. Attempt p95 was **1.507 s**, separate warmup **4.575 s**. The existing snapshot CLI accepted **0/12** at **2.003 s** p95. The model met the pilot latency target, not the 95% relevance gate; 24 attempts repeated eight distinct windows. See [reproduction commands and protocol limits](DECISIONS.md#phase-2c--do-not-enable-hybrid-investigation-selection).

### Detector and early warning

Run `npx --no-install tsx evaluation/detector-robustness.ts` to reproduce the recovered Phase 2B logistic regression result: **90.88%** balanced accuracy, **96.75%** recall and **15.00%** false alarms vs **6.75%** for rules. Transients accounted for 49 of the model's 60 false alarms. These are window-level rates and not directly comparable to the new frame-level rates below.

Run `npx --no-install tsx evaluation/phase2c-ml/cli.ts` for the CPU rules/LR/deep autoencoder comparison. This is a new runnable implementation, not an exact reproduction of the historical linear autoencoder: its reported 13/500 false alarms vs 8/500 for rules lack a runnable historical implementation in the recovered checkpoint. The new study fits on 288 episodes, chooses thresholds on 96 validation episodes, and scores 144 final episodes with benign transients, recovery, mixed incidents and three final-only families. No threshold is chosen using final labels.

| Final holdout | Frame recall | Frame false alarms | Incidents detected | Recovery false alarms |
| --- | ---: | ---: | ---: | ---: |
| Shipped rules | 38.44% | 3/2,855 (0.11%) | 62/112 | 2/336 |
| Logistic regression | 77.54% | 36/2,855 (1.26%) | 102/112 | 15/336 |
| Deep autoencoder | 75.87% | 217/2,855 (7.60%) | 94/112 | 210/336 |

The autoencoder missed the 1.6% target. Logistic regression improved recall over rules in this study but added false alarms, particularly around transients and recovery. The learned arms see two prior frames while rules see only the current frame. This single seeded synthetic study does not establish generalization or a fair model-only gain. Both remain offline.

Run `npx --no-install tsx evaluation/early-warning.ts` for the preserved CPU benchmark. Persistence produced no pre-crossing warnings; linear trend warned on 24/24 gradual crossings (mean lead 5 samples, 7/1,108 false alarms) and 2/2 rise-then-recovery crossings (mean lead 4 samples, 125/2,455 false alarms). It missed all 24 abrupt crossings and had no stable-run false alarms. Lead is conditional on successful warnings and samples have no wall-clock duration.

## Final release gates

- [x] Frontend integration merged into `main` through PR #46
- [x] PR #46 application CI and repository quality passed; latest browser job passed (8 existing Playwright tests plus new replay test in subsequent CI)
- [ ] Independently review actual desktop and 320px mobile screenshots against the selected design reference; **not verified**
- [ ] Confirm browser keyboard focus, reduced-motion, replay pause/seek, and evidence-to-chart alignment on the release build
- [ ] Confirm server-backed preview deployment supports `POST /api/diagnose`; static-only deployment cannot confirm on server
- [ ] Capture and review the final 2–4 minute MP4 demo
- [ ] Verify public repository visibility, Devpost entry, required form fields and any organizer-specific rules
- [ ] Obtain explicit approval before any production deployment or external submission

## QA reproduction

Use Node 22+. Run `npm ci`, `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`, and `npm run test:browser` with Playwright Chromium installed. See [M3B walkthrough](M3B_WALKTHROUGH.md) for existing detailed browser and offline scenarios. Review the PR #46 GitHub Actions logs for CI evidence. Do not treat passing CI as visual sign-off.

## Submission description (draft; verify competition rules)

**ATLAS AI** is an evidence-first cloud incident investigation prototype. It replays synthetic infrastructure signals, connects diagnosis citations to the exact observation, presents an explicitly simulated signal topology, and supports English and Bahasa Melayu. The local diagnostic baseline uses deterministic rules and communicates uncertainty and human approval requirements. Separate offline research evaluates AI-assisted investigation selection and fault-tolerant evidence policies. The competition demo does not use live cloud telemetry or claim autonomous remediation.
