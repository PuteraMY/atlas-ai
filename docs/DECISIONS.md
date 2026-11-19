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
