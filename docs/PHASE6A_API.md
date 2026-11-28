# Diagnosis contract for Claude

Use the existing same-origin `POST /api/diagnose`. The request body is a single scenario from the shared `DiagnosisRequest` type. Results describe a generated scenario. No customer telemetry, infrastructure actions or credentials are accepted.

The current client continues to request ordinary JSON and validates its exact shape. To opt into v2, send the exact media type `application/vnd.atlas.diagnosis.v2+json` in `Accept`. The exported `DiagnosisV2` TypeScript interface lives in `server/diagnosis-v2.ts`; import it with `import type`. Check the response content type and `contractVersion === 2` before using its extra fields. Do not pass the extended object directly to the strict v1 validator. The v1 projection consists of `scenario`, `result` and optional `selection`; compare that projection with the local canonical assessment.

| Field | Meaning in the release candidate |
|---|---|
| status.source | `synthetic-replay` identifies the telemetry shown on screen. |
| status.inference | `disabled` for server-confirmed rules. An explicitly injected and verified read-only adapter can produce `selection-accepted`. Rejected, failed or overdue selection gives `fallback` with a reason in the existing result. |
| explanation.observations | Actual measured value is linked by evidenceId. Each record includes metric, unit, inclusive threshold and first observed breach or null. |
| uncertainty | Causality is unverified. Confidence is null. Translate the existing diagnosis and its uncertainty in the user's selected language. |
| prediction | `unavailable` with null horizon/value. Research predictions and their synthetic success rates are unsuitable as live risk estimates. |
| status.requiresApproval | Always true. The only model-selectable operations are read-only investigative suggestions. |

Keep the local result while confirmation is pending, denied, timed out or cancelled. A 429 includes a retry interval. Never retry automatically in a loop. Cancel on scenario switch. Test mobile, keyboard, reduced motion, evidence links and both languages after Claude integrates. Astra owns the server, offline experiments and contracts. Claude owns the approved mockup implementation, UI copy, chart presentation and interaction.

## Ingress rehearsal

The Node entrypoint binds to loopback. In proxy mode set `ATLAS_TRUST_LOCAL_PROXY=1` and supply the same random 32-byte hexadecimal `ATLAS_INGRESS_TOKEN` through the service manager to Caddy and Node. The existing Caddy judge authentication is still required. Caddy replaces the identity and token headers and strips browser authorization before proxying. Node authenticates every upstream request including health probes. Keep the token out of URLs, browser code, logs and version control. Direct loopback mode ignores identity headers. A process running as the same OS user remains inside the trust boundary.

Each principal has four concurrent diagnosis slots, a 24-token burst and a refill of four requests per second. The process admits up to 16 active diagnoses, a 60-token global burst and 128 connections. An injected adapter has its own four-call limit. A cancelled adapter keeps its slot until the underlying work settles. Deterministic fallback and existing evidence are available while the adapter is saturated. The production constructor supplies no model adapter.
