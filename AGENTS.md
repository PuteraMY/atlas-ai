# ATLAS AI — Engineering Agent Rules

ATLAS AI is a competition-grade autonomous cloud intelligence product. Prioritize verifiable functionality over cinematic mockups.

## Non-negotiable rules
- Never claim an integration, metric, incident, model recommendation, or remediation is real unless it is supported by a working implementation and evidence.
- Separate simulated demo data from live telemetry, visibly and in documentation.
- No autonomous infrastructure mutation: remediation requires explicit human approval, scoped credentials and an audit trail.
- No production deployment, merges, force pushes, destructive operations, cloud spending or new paid services without owner approval.
- Never commit credentials. Use environment variables and GitHub Actions secrets; least privilege.
- Preserve existing work. Use feature branches and PRs. Record architectural decisions in docs/DECISIONS.md.
- Read and follow applicable project-local and upstream-verified Agent Skills; do not claim skills are installed plugins merely because they are linked.
- Code, tests and technical docs in English. User-facing language should support Bahasa Melayu and English.
- Accessibility, responsive mobile behavior, reduced motion, keyboard support and performance are required.
- Run and report actual tests. Do not claim checks pass unless executed.
- Security: validate inputs, isolate provider adapters, rate-limit costly requests, redact secrets and sensitive telemetry.
- Competition submission must follow the actual event rules and rubric once verified.

## Milestone boundaries
M0: product brief, architecture, evaluation rubric and testable demo scenario.
M1: functioning local/simulated telemetry ingestion, deterministic incident detection, dashboard.
M2: explainable AI diagnostics with evidence, uncertainty and cost controls.
M3: approval-gated remediation proposals and audited action simulation.
M4: real cloud read-only integration if feasible, security, testing and competition demo.
Do not begin implementation milestones or paid AI runs without owner direction.

## Acceptance gates
Each feature needs a working path, error/empty/loading states, tests, evidence, security review, and documentation. Distinguish unverified plans from completed work.
