# ATLAS AI — Autonomous Cloud Intelligence

Trace a cloud incident from its first observed threshold crossing to a cited, read-only investigation.

**Entrant:** Putera Puteraaqmal, individual project. **Entry:** [existing Devpost project](https://devpost.com/software/atlas-ai-autonomous-cloud-intelligence).

### Who is the project for, and why would they use it?

ATLAS helps cloud operators and students investigate an unfamiliar incident. An error-rate chart can show a spike without telling a responder when it first became visible, what other signals did, or which observation supports a recommendation. ATLAS links the finding, chart, timeline and recommendation to the same replay. A student can follow that reasoning in English or Bahasa Melayu. We have not measured a reduction in incident response time with real operators.

### What did we build or improve during the event?

Before the event, ATLAS had synthetic telemetry, M2 deterministic assessments and a server confirmation API. During the event we added file-backed crash-recovery experiments, interactive replay, a keyboard-accessible signal map and bilingual evidence inspection. We trained and qualified candidate models separately, published their negative results, reconstructed the dashboard and packaged the complete Node application for authenticated HTTPS review. The new interface preserves the earlier evidence IDs and thresholds. [Event-period development](https://github.com/PuteraMY/atlas-ai/pull/46) · [Model qualification](https://github.com/PuteraMY/atlas-ai/pull/59) · [Dashboard reconstruction](https://github.com/PuteraMY/atlas-ai/pull/60)

### How did we use AI?

We trained a linear detector and a two-layer neural detector on synthetic signal histories. We also evaluated a constrained local language model for choosing a read-only investigation. Training, calibration and held-out scoring used separate data. Some candidates performed well on ordinary inputs but lost recall or withheld decisions under shift. These experiments informed the release decision. The competition app runs the M2 rules engine. It identifies each hypothesis as rule-based, shows uncertainty and links the reported values to observations. Predictions and live inference are disabled.

Claude and OpenAI coding agents assisted with implementation, evaluation harnesses, frontend design iteration, tests and debugging. The human entrant directed the project and has final approval over the visual design and release. The training and scoring data are synthetic. There is no claim of independent human adjudication or live-cloud validation. The frontend uses React, TypeScript, Vite, Lucide and a self-hosted Space Grotesk font. The backend uses Node. The preview uses Docker, Caddy and Render Free. [Architecture and API](docs/PHASE6A_API.md) · [Third-party notices](public/THIRD-PARTY-NOTICES.txt)

### How can people use it, and what does it achieve?

Choose **Start investigation** to open the error-surge scenario. Select the first crossing in the incident timeline. At 09:40 the error rate reached 6.1%, above the fixture's 5% threshold. At the latest observation, 09:55, the error rate was 11.8% and CPU was 38%. Select the cited observation, inspect the corresponding chart point, then choose **Check on server**. The same-origin Node API validates the scenario and confirms the deterministic finding. The proposed next step is to inspect application logs and dependency health.

On the frozen synthetic qualification, the learned detector identified 1,978 of 2,310 active observations (85.63% recall), with 8 false alerts among 1,338 inactive observations (0.60%). It missed the 90% recall gate. The combined selector accepted 0 of 112 eligible episodes on the original timestamp format. A separate UTC-normalized sensitivity run accepted 82 of 112, all 82 relevant and grounded, below the 80% coverage gate. These are offline research results. For the interactive demo, all four scenarios use deterministic rules. [Results, denominators and reproduction](docs/PHASE6A.md)

### What are the limitations, and what happens when something goes wrong?

Each replay contains 12 observations, five minutes apart. The first observed breach gives a bound on onset. It cannot establish the exact time or root cause. The topology shows signal flow within a fixture. The app has no live customer telemetry, cloud credentials or infrastructure-changing operations. On a failed or timed-out server request, the local finding remains available with its citations and a retry control. Human approval is required for any action outside the app.

### Access and media handoff

| Field | Verified value or remaining action |
|---|---|
| Source code | https://github.com/PuteraMY/atlas-ai — private at release rehearsal. Owner approval required before changing visibility. |
| Owner preview | https://atlas-ai-owner-preview.onrender.com — authenticated full app. Credentials are supplied privately. |
| Final live website | Awaiting production approval and external judge-access verification. |
| Video | Awaiting visual approval, final-site recording and verification of an embeddable YouTube or Vimeo URL. The earlier rehearsal is excluded. |
| Team | Putera Puteraaqmal. Owner confirmed individual participation. The public roster contains one member and displays the existing account name in lowercase. |
| Private participant form | No receipt found in the connected mailbox. Devpost registration and submission relationships are visible. Only a participant receipt, signed-in response confirmation or organizer confirmation can establish form completion. |

The prepared capture sequence covers the problem, replay, interactive topology, first crossing, server confirmation, offline qualification and bilingual controls. The seven scenes have a combined target duration of 173 seconds. [Screen captures and recording procedure](docs/PHASE6C_RELEASE.md) · [Official requirements](https://global-ai-builders-challenge.devpost.com/#what-to-submit)
