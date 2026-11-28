# Experimental AI demonstration (research only)

ATLAS preserves its validated M2 rules-first operational diagnosis. This opt-in feature evaluates frozen Phase 6A **trained model weights** in the browser on the existing twelve-sample synthetic telemetry fixtures.

## What actually runs

- The existing `evaluation/phase6a/ml/inference.ts` inference routine with committed, reproducible `weights.json`.
- ML detector, two-hidden-layer neural detector, and a fused detector.
- Each scenario becomes a timestamped ISO-8601 sequence with five-minute spacing; no fabricated cloud observations and no external model requests.
- The UI displays the model's raw *synthetic-calibrated anomaly score*, experimental alert/clear decision, and the feature with greatest single-stream-replacement sensitivity.
- No prediction horizon, safety decision, live monitoring or automated remediation is activated. Inference is purely comparative and does not influence the canonical server API, incident diagnosis, or recommended actions.

## Limitations and published qualification

The Phase 6A independent synthetic qualification did **not** meet the recall target: ML recall 85.63%, neural recall 82.29%, fused recall 84.20%. Under shift, generalization remained insufficient. Forecasting and the combined LLM selector also failed relevant gates. The research models therefore **must not be represented as production-ready or shown as real-world confidence scores**.

Training and evaluation evidence: [Phase 6A](PHASE6A.md). The model lab never sends telemetry to a remote provider and is independent of hosting credentials.

## How to verify

Run `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`, and `npm run test:browser`.
Select Error surge, expand **Experimental model lab**, inspect the three distinct research scores, switch to Healthy baseline, and confirm that the results are recomputed. The rule-based diagnosis, server-check and evidence links must remain unchanged. The page explains both synthetic provenance and release limitations in English and Bahasa Melayu.

**Deployment policy:** keep this branch separate until CI and mobile/browser inspection pass. No production deployment, security status change, Devpost edit or model qualification claim is implied by this commit.
