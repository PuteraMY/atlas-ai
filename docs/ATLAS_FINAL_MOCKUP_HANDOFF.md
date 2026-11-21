# ATLAS AI — Approved Final Visual Direction (Claude Handoff)

## Source of truth
The owner selected the **first cinematic Bahasa Melayu ATLAS AI dashboard mockup** (the version with the large blue cloud and globe in the hero, service topology and AI Investigator side by side, metrics, incident replay and remediation). It was re-uploaded and explicitly approved in ChatGPT on 22 Nov 2026. **Do not substitute later V2/V3 mockups.** The actual image is not embedded in this repository; request the exact approved reference image from the owner or the task handoff if pixel-level comparison is needed. Do not claim pixel fidelity without it.

## Visual direction
- Dark, premium command-center dashboard; deep navy surfaces, controlled cyan/blue/violet highlights, restrained glow and fine separators.
- Left sidebar with Bahasa Melayu labels; top navigation and EN/BM toggle.
- Hero: prominent ATLAS branding, short value proposition, cloud/server visualization and subtle globe backdrop; visuals must be lightweight and optional for reduced motion.
- Four KPI cards: incident status, latency, error rate, CPU, availability; use real values from existing synthetic scenarios, not hardcoded invented live metrics.
- Center: interactive service topology showing users -> load balancer -> API gateway/app/database -> storage; explicitly label simulated topology unless connected to real data.
- AI Investigator: prominent panel with evidence-linked diagnosis, uncertainty/abstention state, investigation steps and clear provenance; no invented 94% confidence.
- Lower: metric trend chart with actual synchronized replay cursor, event timeline, evidence citations and recommended actions. Never execute cloud mutations from demo UI.
- Human approval gate for any remediation; simulated mode must not imply real execution.
- Strong hierarchy, disciplined spacing, readable typography, purposeful microinteractions; avoid excessive neon, gratuitous gradients and generic AI-looking decoration.

## Engineering constraints
1. Read AGENTS.md and relevant official Agent Skills. Preserve M2 diagnostic baseline and all M3M/M3N research code/results.
2. Continue from existing frontend PR #38; inspect its current mergeability and sync with main safely. Do not overwrite concurrent changes.
3. Implement responsive desktop/tablet/mobile layouts; keyboard navigation, visible focus, semantic labels, contrast, reduced motion, EN/BM copy.
4. Replay controls must work (play, pause, seek, timer cleanup, scenario switching), and evidence interactions must focus corresponding observations.
5. Distinguish synthetic demo telemetry from connected live sources in every relevant screen.
6. Run and report actual results for typecheck, lint, unit tests, Chromium browser tests and build. Attach desktop/mobile screenshots and note any gaps. Never claim unrun checks passed.
7. Iterate to polish the actual product against the owner's reference; update PR #38 with implementation evidence, screenshots and remaining gaps.
8. Do not merge, deploy production, modify secrets, force-push or perform destructive operations without owner approval.

## Acceptance
A polished, functioning, accessible bilingual demo matching the **owner-selected** cinematic mockup's visual identity while remaining truthful about AI capability and data sources. PR and tests ready for human review, not auto-merged.
