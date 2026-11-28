# ATLAS AI competition review candidate

## Owner preview

Open the **atlas-owner-preview** artifact from the application CI run for the review commit. Extract the ZIP and open `atlas-review.html` in a browser. All graphics, font and application code travel with the file. Its content security policy blocks network connections. Scenario selection, replay, evidence inspection, language switching and local diagnosis work offline. Choosing **Check on server** in this version demonstrates the explicit failure state.

For the complete experience including successful confirmation, use Node 22+, run `npm ci && npm run build && npm start` in this checkout and visit `http://127.0.0.1:8080`. To reproduce the portable artifact, run `python3 tools/owner_preview.py atlas-review.html` after building.

| Desktop | Tablet | Phone |
|---|---|---|
| [1920 px, English](visual-qa/phase6c-1920.jpg) · [1440 px, BM](visual-qa/phase6c-1440.jpg) | [768 px, English](visual-qa/phase6c-768.jpg) | [390 px, English](visual-qa/phase6c-390.jpg) · [320 px, BM](visual-qa/phase6c-320.jpg) |

To reproduce the five full-page screenshots, start the built Node site and run `PLAYWRIGHT_CHROMIUM_EXECUTABLE=/usr/bin/chromium node tests/visual-qa.mjs`.

## Devpost project description draft

**Who is it for?** During incident triage, an operator may see a rising error rate alongside noisy, healthy signals. ATLAS lets the operator move from a finding to the exact sample behind it and choose a safe next investigation. The synthetic scenarios also give trainees a repeatable exercise in English or Bahasa Melayu.

**What did we build?** The competition workspace combines a browser replay engine, keyboard-operable charts, a selectable signal map, and a same-origin Node diagnosis endpoint. Phase 6C reconstructed the interface on the tagged Phase 6A candidate. It reused the existing M2 rules, M3 contracts, scenario fixtures and offline studies. Claude's checkpoint informed the placement of topology beside the investigator. The owner should confirm team attribution and the event-period contribution against the commit history before publication.

**How did we use AI?** Claude and OpenAI coding agents contributed to implementation, research, testing and design iteration. Product research trained and evaluated detectors, a neural network and a constrained local language selector on separate synthetic partitions. The qualified release behavior is deterministic. The production constructor supplies no inference adapter. The investigator displays the decision source, cited observations, a hypothesis, its uncertainty and an advisory. The individual infrastructure graphics were rendered for ATLAS in Blender and with geographic outlines from [Natural Earth](https://www.naturalearthdata.com/about/terms-of-use/). The self-hosted Space Grotesk font includes its [OFL license](../public/fonts/OFL.txt).

**What can judges reproduce?** Start with **Start investigation**. On the error-surge fixture the first observed breach is 6.1% at 09:40 against a 5% threshold. The latest reading is 11.8% at 09:55. CPU at that instant is 38%. Select each citation, inspect the chart and use **Check on server**. A successful response confirms the M2 finding. The read-only recommendation is to inspect application logs and dependency health. The data contains neither service call edges nor measured uptime, so the map shows replay signal flow and the fourth KPI reports the fixture's request count.

**Where does it fail?** The samples are synthetic and five minutes apart. An exact onset time and root cause cannot be established. The frozen ML qualification counted 1,978/2,310 active origins detected (85.63%) and 8/1,338 false alerts (0.60%). The combined selector accepted 0/112 eligible episodes on the original wire format. In a separate UTC-normalized sensitivity analysis it accepted 82/112 eligible episodes, all 82 relevant and grounded. That coverage fell below 80%. A cold local language path took 9.122 s at p95 across five sessions, exceeding the five-second target. Predictive warnings, model confidence and live remediation are unavailable in the competition route. On request failure, the local finding and its citations remain available. [Recorded experiments, denominators and limitations](PHASE6A.md)

## Judge access and final video

The Node entrypoint serves the built client, local assets and diagnosis on one origin. For the owner-approved hosted site, the existing Caddy configuration provides TLS, authenticated judge access and an identity-bound loopback proxy. Configure credentials through the service manager. Verify the final HTTPS URL, judge credentials and both API and static assets from a fresh unauthenticated browser followed by a judge login. Judge access by an externally hosted URL remains pending. [Ingress setup](PHASE6A_API.md#ingress-rehearsal)

To check all seven scene interactions without creating a video, run `PLAYWRIGHT_CHROMIUM_EXECUTABLE=/usr/bin/chromium node tests/record-demo.mjs --rehearse` against the local server.

After the owner approves the rendered site and the final deployment, run the recording pipeline against the approved URL with Playwright Chromium, FFmpeg and eSpeak NG installed. Install the Playwright video helper with `npx playwright install ffmpeg`. The seven scenes total 173 seconds. The script writes H.264 video, AAC narration and English captions. The existing `docs/demo/atlas-demo.mp4` is a rehearsal.

```bash
DEMO_URL=https://approved-host.example PLAYWRIGHT_CHROMIUM_EXECUTABLE=/usr/bin/chromium \
  node tests/record-demo.mjs test-results/approved-video
ffprobe -v error -show_entries format=duration:stream=codec_name,width,height \
  -of json test-results/approved-video/atlas-demo.mp4
```

For a judge-authenticated deployment, supply `DEMO_JUDGE_USER` and `DEMO_JUDGE_PASSWORD` through the process environment. The recorder scopes HTTP authentication to the configured HTTPS origin. Review captions, audio and the entire video at normal speed. Confirm that an unauthenticated viewer can play the final YouTube or Vimeo embed. Public repository visibility, team roster, entrant forms, final video and Devpost submission require owner action or approval. The verified deadline is 29 November 2026 at 07:00 MYT. [Competition requirements](COMPETITION_REQUIREMENTS.md)


## Verification notes

The five full-page captures cover the error-surge scenario on the production build. At 1440 and 1920 px, topology and assessment share a row above charts, replay and actions. At 768 px the actions span the full tablet row. At 390 and 320 px all sections stack and scenario navigation moves into a keyboard-accessible drawer. The mobile hero and wrapped Malay controls fit within 320 px. The topology illustrates source-to-assessment signal flow. Visual sign-off belongs to the owner.

Both JSON representations returned HTTP 200 with three cited observations for all four scenarios. The v2 responses require approval, identify disabled inference and carry no prediction. Browser checks exercise rate limiting, invalid responses, cancellation, timeout, retry and fallback. The portable artifact has an additional disconnected-browser check. The managed workspace browser blocks direct file navigation, so the artifact check loads the single HTML document over loopback and then disconnects.

The npm audit returned zero known dependency advisories. Gitleaks 8.30.1 scanned reachable Git history with secrets redacted. Its one historical match is the pinned tokenizer SHA-256 at `evaluation/phase6a/hybrid/model_server.py:14`, used to verify a local artifact. No credential was identified in that result. The repository was private at review. The 66-case protected corpus and frozen training and evaluation manifests match the Phase 6A baseline.
