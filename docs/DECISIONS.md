# Architectural decisions

## ADR-001: Competition-first, evidence-driven development
Status: proposed.
Use a deterministic simulated incident as the initial end-to-end vertical slice, explicitly labeled as simulated. Integrate real read-only cloud data only after security and competition requirements are confirmed.

## ADR-002: Human approval for actions
Status: proposed.
No automatic destructive or cost-incurring cloud actions. Every proposed remediation requires approval and audit evidence.

## ADR-003: Cloud AI provider separation
Status: proposed.
Keep model routing server-side, optional, bounded and replaceable; no keys or raw secrets in client code.

## ADR-004 — M3A diagnosis boundary

The M2 validator and deterministic fallback landed in [#6](https://github.com/PuteraMY/atlas-ai/pull/6). M3A builds on the evidence dashboard commits from [#7](https://github.com/PuteraMY/atlas-ai/pull/7). The [Claude architecture review](https://github.com/PuteraMY/atlas-ai/actions/runs/44544626589) proposed a scenario-only request and optional server-side inference. At the audited main revision `c3e7c82`, the repository had a Vite client and rule engine with no HTTP service or deployment configuration.

M3A adds a same-origin Node handler to Vite development and local build preview. The dashboard displays the current scenario's local result immediately. An explicit check posts only the scenario ID. The handler rebuilds the canonical demo evidence and returns the existing M2 result with a disabled-provider reason. A five-second client deadline, an 8 KiB response limit and comparison with the selected fixture protect the display against hangs, stale results and untrusted response text. The application never accepts customer telemetry or provider output over this route. Missing evidence produces an empty assessment.

The server exposes an optional adapter interface for selecting a read-only investigation check from a canonical snapshot. Its only accepted output is a known check ID and a single matching evidence ID whose metric exceeds the corresponding M1 threshold (inclusive). The application owns all displayed text. The existing M2 validator binds the diagnosis to the snapshot and preserves deterministic severity and approval. Both server and client validate this selection. Errors, invalid output or a two-second adapter deadline return the rule result. Only automated tests inject an adapter. The shipped route has no provider configured.

A live provider still requires an approved integration, a scoped prompt, authorization, quotas and spend controls. The existing M2 candidate validator alone cannot establish whether arbitrary prose follows from a cited metric.
