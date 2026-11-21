// Verify downloaded CI artifacts or local replays against the complete reference result.
// Keep sample counts, probe pass/fail, safety gates, counterexamples and per-event data in the digest.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import process from 'node:process';
import { URL } from 'node:url';
import { log } from 'node:console';

const report = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const reference = JSON.parse(readFileSync(new URL('../../docs/evaluation/m3n-v1-summary.json', import.meta.url), 'utf8'));
delete report.node;
for (const arm of Object.values(report.summaries)) {
  delete arm.latencyMs.p50;
  delete arm.latencyMs.p95;
}
for (const probe of report.probes) delete probe.elapsedMs;
const digest = createHash('sha256').update(JSON.stringify(report)).digest('hex');
assert.equal(digest, reference.functionalSha256, 'Crash-consistency artifact differs from the reference replay');
log('M3N functional SHA-256', digest);
