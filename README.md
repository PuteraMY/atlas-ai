# atlas-ai
ATLAS AI — An autonomous cloud intelligence platform for infrastructure monitoring, AI-powered diagnostics, cost optimization, and human-approved remediation.

## Run the M3A demo locally

Use Node 22 or later. Run `npm install` and `npm run dev`. Select a synthetic scenario and choose **Check on server** under **Incident assessment**. The local finding appears immediately. A successful request confirms the rule-based assessment and its cited evidence. If the request fails, the dashboard keeps the local assessment and offers a retry.

For a built-client check, run `npm run build` followed by `npx vite preview`. Both local servers handle `POST /api/diagnose` with an `application/json` body such as `{"scenario":"latency"}`. Allowed scenarios are `healthy`, `latency`, `errors` and `saturation`. The response contains the scenario and M2 diagnostic result including source, observation time, citations, uncertainty and approval requirement. Invalid JSON or fields return 400, unsupported methods 405, oversized bodies 413 and incompatible media types 415.

The frontend and endpoint use deterministic simulated telemetry. The default server has no model provider configured and needs no credentials. Automated tests inject an adapter to exercise the evidence-constrained AI selection path, deadline and fallback. Serving only the static `dist/` directory provides the local rule assessment. Server confirmation requires the Node handler. No production hosting is configured.

Run `npm run typecheck`, `npm run lint`, `npm test` and `npm run build` to verify the checkpoint.
