# ATLAS AI — Devpost final fields (2026-11-29)

**Status:** Project write-up updated; submission still pending until the video is hosted and final confirmation is given. Do not submit an invented video URL.

## Required: What did your team build or improve during this hackathon?

ATLAS AI began as an evidence-first deterministic M2 cloud incident investigation prototype. During the challenge we completed a more expressive, accessible bilingual investigation workspace with a redesigned responsive dashboard, playable and seekable incident replay, simulated signal topology, source-linked observations and a bounded same-origin server confirmation path. The original M2 rules assessment remains stable and can operate locally during network failure.

We also integrated a real, opt-in research lab that runs our frozen Phase 6A trained machine-learning, neural and fusion model weights against the selected synthetic telemetry. The three experimental scores are computed from the model code, not hardcoded UI values. This research module is isolated from operational conclusions because the models did not satisfy all prespecified release gates. Our work includes reproducible synthetic evaluation and browser QA. Development milestones: PR #59 (model qualification), #60 (visual/mobile release), #62 (trained model demo). We preserve all earlier M2 work; the challenge contributions are explicitly distinguished from the pre-event baseline.

## Required: How did your team use AI?

AI was used in two clearly identified ways. In the product, we trained and implemented machine-learning and neural model candidates and a fused detector. The optional model lab now executes those frozen weights directly on the synthetic incident replay and displays the computed experimental scores. Their independent synthetic qualification reported recall of 85.63% (ML), 82.29% (neural), and 84.20% (fusion), below the required safety/recall criteria. The candidates remain research-only, do not replace the rules-first incident diagnosis, and cannot autonomously change cloud infrastructure.

AI also assisted development: Claude and Astra supported frontend, code and design tasks, with application CI, unit/integration evaluations, browser tests and owner review used to check outputs. We do not claim real cloud telemetry, successful production model deployment, or real-world benchmark reliability. The evaluation notes and frozen artifacts are in GitHub.

## Optional: How can judges run or evaluate your project?

GitHub: https://github.com/PuteraMY/atlas-ai (must be public before the final submission).
Node.js 22+; run `npm ci` and `npm run dev`. Open the displayed local site. Choose **Start investigation**, review the simulated error surge, click the first threshold-crossing event and a cited observation, then **Check on server**. Scroll to **Experimental model lab**, choose **Run experimental AI models**, inspect the ML / Neural / Fusion results, and switch between error surge and healthy baseline to observe real recomputation. The interface also supports Bahasa Melayu.

For the built Node app: `npm run build && npm run start`; access http://127.0.0.1:8080/. Run `npm run typecheck`, `npm run lint`, `npm test`, and `npm run test:browser` for verification. All displayed telemetry is synthetic, no cloud provider is connected, and research scores are not qualified as production diagnoses.

## Items still required before pressing Submit

- Public GitHub visibility and an owner check that no sensitive materials will be exposed
- Accessible 2–4 minute YouTube or Vimeo demo video recorded from the real application
- Correct team roster and final acceptance/disclosures
- Explicit owner confirmation to submit on Devpost
