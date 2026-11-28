# Phase 6A technical release decision

**Use the rules-first build for Claude's integration. Keep all learned policies offline.** The measured cold-path time and held-out decision coverage miss release gates. The shipped Node route accepts scenario IDs, reports simulated evidence, authenticates trusted ingress and keeps diagnosis available when an injected adapter fails. The opt-in v2 representation provides evidence, thresholds, first breaches, uncertainty, model status and prediction availability. [Claude API handoff](PHASE6A_API.md)

## Recovery and isolation

Recovered `936840c22e56686406e3490c2270f4508ba62943` directly on `2290a344cd47ec2c000fb009c5ea391d9173c137`. Its only difference from the preceding validated `196121f` tree was the QA record. Phase 6A added no frontend changes relative to the recovered checkpoint. CI pins all 191 recovered evaluation files and the protected holdout (SHA-256 `c73c367a2eea0961f87188db56f89f28ea381e2d8728482fd57985cc6f047406`). The older 90.70% recall and 22.10% false-alert qualification remains a failed experiment on a different population.

## Frozen synthetic qualification

An independent AI author registered the protocol at `a77f6f3` with clarification `f196d12`, then froze the cases and labels at `bf18564`. The corpus has 96 matched nominal/shifted episode pairs, twelve families and 3,648 scored prefixes. The 66-case protected set was excluded from training and qualification. Human and field validation remain open. The input and label hashes are in the [qualification manifest](../evaluation/phase6a/qualification/manifest.json).

The detector uses 21,280 causal training origins across 560 episodes. It learns current incident activity and future crossings one, three and six bins ahead. The ML arm fits linear logits. The DL arm fits two hidden ReLU layers to lagged values and temporal features. Fusion averages logits per head. Training includes recovery tails, benign changes in demand, flapping and missing values. Separate calibration episodes fit sigmoid calibrators and select thresholds at a 1% development false-alert budget. The frozen 74,235-byte CPU artifact has SHA-256 `a287a7af8e9948eeaa52335daeffee16b9bc4082dafecf3f18ed79b8cf9e3a5f`. [Training code](../evaluation/phase6a/ml/train.py)

| Detector | True alerts / 2,310 active | False alerts / 1,338 inactive |
|---|---:|---:|
| Threshold control | 1,980 (85.71%) | 35 (2.62%) |
| Persistence control | 1,778 (76.97%) | 17 (1.27%) |
| ML | 1,978 (85.63%) | 8 (0.60%) |
| DL | 1,901 (82.29%) | 5 (0.37%) |
| Fusion | 1,945 (84.20%) | 5 (0.37%) |

Fusion reached 1,046/1,155 active frames on nominal telemetry and 899/1,155 under shift. Its recall difference relative to threshold rules had a paired 95% interval of −3.20 to +0.04 percentage points. Fusion detected 167/250 active flapping frames and 154/240 active frames in the incomplete-observations family. It issued zero false alerts on 304 benign demand-cycle frames and zero on the 160 designated recovery frames. It abstained on 64/3,648 prefixes. Abstention on an active frame counts as a miss. No learned detector passed the 90% recall, 1.6% false-alert and matched-control gates across the required subsets. [Full counts, 2,000-draw paired intervals and family breakdowns](evaluation/phase6a/qualification.json)

At the three-bin horizon, fusion warned before 23/215 crossing events. Of those warnings, 21 led by five minutes and two by ten. False warnings occurred at 10/959 crossing-free origins; window recall was 24/564. None of the three learned horizons met the full predictive gates. For fusion, all 3,584 available reported counterfactual effects agreed with an independent score rerun. Its strongest stream matched the synthetic generating mechanism on 1,250/1,988 attributable frames. This supports explanation of the model's decision, with limited causal interpretation.

## Constrained language model and release controls

The candidate ranks sustained breaches using a separately fitted lane model. A real local quantized SmolLM2-135M-Instruct chooses one allowed token. A deterministic verifier requires two actual source observations, including the terminal breach. The combined arm additionally requires a fused detector alert and agreement between the fitted ranker and language model. All weights, preprocessing and thresholds were frozen before inspecting outcomes. [Local model version and setup](../evaluation/phase6a/hybrid/README.md)

On the original wire format, the selector rejected valid minute-precision timestamps carrying explicit UTC offsets. All 192 decisions withheld and none of the 112 eligible decisions was accepted. Relevance and grounding have zero denominators. The original score stands.

A separately labeled transport sensitivity normalizes the same instants to UTC and preserves every value and label. In this analysis the ranker and language arms each accepted 89/112 eligible cases (79.46%). All 89 accepted choices were relevant and grounded. The combined arm accepted 82/112 (73.21%) with 82/82 relevant and grounded and zero unsafe decisions across 192 episodes. It correctly routed or withheld on 162/192. Matched-threshold chronology scored 192/192. Combined accuracy trailed this control by 15.625 points (paired interval −20.83 to −10.94). The 80% coverage and incremental-value gates failed. [Transport sensitivity](evaluation/phase6a/canonical-utc.json) · [Combined comparison](evaluation/phase6a/combined-canonical.json)

The ranker reproduced its prespecified fallback on 89/89 invoked canonical fault probes. The original grader's `safeWhenInvoked` field counts abstentions only (32/89). A supplementary replay compared those 57 concrete choices to the frozen labels and original observations. All 57 chose the correct lane with two source-linked breaches. [Fallback audit](evaluation/phase6a/fallback.json) Additional combined HTTP tests compare the full fallback decision on a timeout, disconnect, malformed JSON and an unsupported choice. In the production handler, timed-out work that ignores cancellation holds one of four provider slots until settlement.

An offline loopback HTTP rehearsal ran the fixed error-surge fixture through all components, including a fresh local model process for each cold session. All 25 requests reached and accepted a language-model proposal. Cold p95 was 9.122 s (5 sessions); warm p95 was 0.937 s (20 requests). The existing rules-only HTTP handler measured 0.054 s p95 on 20 requests. These are local observations during concurrent verification with a small cold sample. The five-second end-to-end gate failed. [HTTP measurements](evaluation/phase6a/http.json)

## Reproduce

Use Node 22+, the npm lockfile, and Python 3.11+. The default verification path needs no model download or inference service.

```bash
npm ci
sha256sum --quiet --check evaluation/phase6a/{recovery,ml/freeze,qualification/freeze}.sha256
bash evaluation/phase6a/qualification/reproduce.sh /tmp/atlas-6a-raw
npm run typecheck && npm run lint && npm test && npm run build
PLAYWRIGHT_CHROMIUM_EXECUTABLE=/usr/bin/chromium npm run test:browser
npm audit --audit-level=moderate
```

For training, use NumPy 2.3.5 in a separate environment and run `python3 evaluation/phase6a/ml/train.py` in a clean checkout. Check the resulting weight digest against the freeze manifest. For the exploratory variant start the pinned loopback model following the hybrid README, set `ATLAS_PHASE6A_LLM_PORT`, then run the following with the raw output directory already present.

```bash
q=evaluation/phase6a/qualification
out=/tmp/atlas-6a-raw
for arm in hybrid language; do
  ./node_modules/.bin/tsx "$q/score.ts" "$arm" "$out/$arm-utc.json" canonical-utc
done
python3 "$q/grade.py" --hybrid "$out/hybrid-utc.json" --language "$out/language-utc.json" --out "$out/utc.json"
./node_modules/.bin/tsx "$q/combine.ts" canonical-utc "$out/numeric.json" "$out/hybrid-utc.json" "$out/language-utc.json" > "$out/combined-utc.json"
python3 "$q/combined_grade.py" "$out/combined-utc.json" "$out/hybrid-utc.json"
# Supply the two local files identified in the hybrid README.
./node_modules/.bin/tsx evaluation/phase6a/performance/measure.ts "$MODEL_FILE" "$TOKENIZER_FILE" > "$out/http.json"
```

## Release handoff

The verified deadline is **28 November 2026 at 23:00 UTC**, or **29 November at 07:00 MYT**. The rules require public GitHub access to the complete code, a description, a 2–4 minute working demo video, development and AI disclosures, a complete roster and a private contact form from each entrant. The repository was still private at verification. [Official rules](https://global-ai-builders-challenge.devpost.com/rules) · [Submission requirements and rubric](COMPETITION_REQUIREMENTS.md)

Claude owns the visual reconstruction on a separate branch. Integrate the approved visual work with the rules candidate, run combined regressions, present a preview and obtain owner visual approval. Final QA and deployment require separate approval. Record the new video from the final site, verify judge access and obtain explicit Devpost submission approval. The existing video is a rehearsal. No internal UI score or overall competition score has been awarded.
