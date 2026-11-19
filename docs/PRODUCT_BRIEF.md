# ATLAS AI — Product brief (draft)

**Working concept:** Autonomous Cloud Intelligence, a platform that helps small teams understand cloud incidents, likely root causes, projected cost implications, and safe next steps.

## Competition narrative
A service experiences increased latency and error rates. ATLAS detects anomalous signals, correlates available evidence, explains plausible causes with uncertainty, proposes a ranked remediation plan, and asks for human approval before any action. The demo must show meaningful before/after metrics and a traceable timeline; simulated data must be labeled.

## Core user
A cloud operations engineer or small team without a full-time SRE function.

## Differentiators to validate
- Evidence-linked, explainable incident diagnosis rather than generic chatbot text.
- Cost/performance/security trade-offs visible together.
- Human-approved remediation with auditability and reversible demo actions.
- Polished, fast, accessible interface on mobile and desktop.

## Proposed architecture (not yet implemented)
- Frontend: React + TypeScript + Vite; lightweight charting and carefully designed motion.
- Data model: normalized telemetry events, services, incidents, hypotheses, proposed actions, approvals, audit records.
- Local demo adapter: deterministic seeded scenarios for reproducible judging.
- AI adapter: optional server-side provider with budget limits and deterministic fallback; no keys in browser.
- Cloud adapters: read-only and opt-in, added only when necessary and feasible.

## Competition evidence
Record actual functionality, reproducible test instructions, security boundaries, architecture diagram, 2–3 minute demo, screenshots and measured performance.

## Open decisions
Exact competition, submission date, eligibility, allowed providers, judging rubric, required cloud platform, budget and live-demo restrictions are not yet verified. Confirm before locking the implementation plan.
