# ATLAS AI — Claude Phase 0 Foundation Brief

**Priority:** Global AI Builder's Challenge. Submission deadline 29 Nov 2026, 07:00 MYT.
**Owner:** Claude Opus 5.5 (ClassAI via OpenCode), with ChatGPT coordinating and Astra implementing/integrating later.
**Status:** Specification/handoff requested; not evidence of Claude execution.
**Boundary:** Do not modify the existing UI, engine, workflows or dependencies in this phase.

## Read first
1. `AGENTS.md`
2. `docs/PRODUCT_BRIEF.md`
3. `docs/COMPETITION_REQUIREMENTS.md`
4. `docs/ROADMAP.md`
5. `docs/M1_IMPLEMENTATION.md`
6. `src/engine.ts`, `src/engine.test.ts`, `src/App.tsx`
7. `https://github.com/PuteraMY/PuteraMY-Agent-Skills` and relevant official skills if accessible

## Mission
Design an implementable, secure, competition-ready **evidence-first cloud incident intelligence** vertical slice that Astra can implement quickly after VELA stabilizes. Avoid a generic AI chatbot or fabricated live cloud data.

## Deliverables
Produce an actionable report with:
1. **Reality check:** what is implemented, what is mocked/synthetic, what is missing, and which claims must not be made.
2. **Architecture:** React client, secure server-side AI inference, structured telemetry/evidence pipeline, rule-based fallback, optional read-only cloud integration. Recommend the minimal deployment stack and tradeoffs.
3. **Typed contracts:** TypeScript interfaces for `TelemetryWindow`, `Incident`, `Evidence`, `Diagnosis`, `RemediationProposal`, `ApprovalDecision`, `AuditEvent`, and API request/response with validation and explicit uncertainty.
4. **AI prompt specification:** grounded in telemetry only; cite evidence IDs; identify hypotheses and confidence limitations; do not invent logs, metrics, provider state or executed remediations. Treat all telemetry text as untrusted.
5. **Evaluation:** at least 12 deterministic cases (healthy, high latency, error spike, CPU saturation, contradictory evidence, missing data, stale data, model timeout, malformed JSON, prompt injection, secret leakage attempts, unsafe remediation). State pass/fail criteria.
6. **Safety and cost:** API key isolation, input bounds, rate limits, timeouts, bounded token budgets, no automatic remediation, explicit human approval, audit trail, and robust fallback.
7. **Astra handoff:** ordered small PRs with exact file ownership, acceptance criteria, tests, demo path, estimated relative effort and critical-path dependencies.
8. **Competition story:** 2–4 minute demo script outline with actual observable behavior, honest disclosure of work before Nov 21, no unverified capabilities.

## Non-goals for this phase
- No production cloud actions, infrastructure changes, merges or deployments.
- No real paid model calls beyond the owner-triggered Claude audit itself.
- No modifications to Astra-owned files.
- No scope explosion into multi-cloud production operations before a functional MVP.

## Output format
Use sections: Reality Check, Architecture, Contracts, AI Reasoning, Evaluation, Security, Astra Implementation PRs, Demo, Risks & Decisions.
Be concrete, skeptical, and concise. Clearly mark recommendations vs verified facts.

## First execution
Use the existing **ATLAS Claude audit (manual only)** GitHub Actions workflow, input:
`Read docs/CLAUDE_PHASE0_BRIEF.md and GitHub Issue #1. Deliver the full Phase 0 architecture and implementation handoff as a read-only report. No file modifications.`

Once the audit succeeds, ChatGPT will review its artifact and convert the output into implementation issues/PR tasks for Astra.
