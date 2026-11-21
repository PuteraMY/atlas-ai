import { createHash } from 'node:crypto';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import type { evaluateWal } from './benchmark';

type Report = Awaited<ReturnType<typeof evaluateWal>>;
const report: Report = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const reference = JSON.parse(
  readFileSync(new URL('../../docs/evaluation/m3o-v1-summary.json', import.meta.url), 'utf8')
);
const { environment, ...functional } = report;
const result = {
  ...functional,
  // Only remove host identity and measured elapsed durations. Keep every cut, byte count, checksum,
  // recovered record, decision, sample count, soft failure and acceptance gate.
  recovery: { ...functional.recovery, p50Ms: undefined, p95Ms: undefined },
  summaries: Object.fromEntries(
    Object.entries(functional.summaries).map(([arm, s]) => [arm, { ...s, latencyMs: { n: s.latencyMs.n } }])
  ),
  rows: functional.rows.map((row) => ({ ...row, recoveryMs: undefined }))
};
const hash = createHash('sha256').update(JSON.stringify(result)).digest('hex');
console.log(JSON.stringify({ environment, functionalSha256: hash }));
assert.equal(hash, reference.functionalSha256, 'WAL functional artifact differs from the reference replay');
