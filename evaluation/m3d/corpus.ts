import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Evidence } from '../../src/diagnostics';
import type { Signal } from '../../src/engine';

export type Intent = Evidence['metric'] | 'monitor' | 'abstain';
export type Episode = { id: string; stratum: string; cluster: string; primary: Intent; samples: Signal[] };
const strata = { healthy: 4, single: 4, multi: 12, ambiguous: 6, insufficient: 6 };
const hashes = {
  inputs: '9871105f12e9d50b6b6ffab4224cb8ad774b116492a8fc6c99bbd7e62e2f78aa',
  labels: 'db70413ed6629b2df6e18f3d63c6a822955e562c431fb0e07c5338231bd662a7',
};
function readPinned<T>(name: keyof typeof hashes): T {
  const bytes = readFileSync(new URL(`./v1/${name}.json`, import.meta.url));
  if (createHash('sha256').update(bytes).digest('hex') !== hashes[name]) throw new Error(`Changed v1 ${name}`);
  return JSON.parse(bytes.toString('utf8'));
}

export function loadCorpus(): Episode[] {
  type Tuple = [string, number | null, number | null, number | null, number];
  const inputs = readPinned<{ id: string; samples: Tuple[] }[]>('inputs');
  const labels = readPinned<Omit<Episode, 'samples'>[]>('labels');
  const byId = new Map(labels.map(label => [label.id, label]));
  if (new Set(inputs.map(row => row.id)).size !== 32 || byId.size !== 32 || inputs.length !== 32 || labels.length !== 32)
    throw new Error('Expected 32 unique inputs and labels');
  for (const [stratum, count] of Object.entries(strata)) {
    if (labels.filter(label => label.stratum === stratum).length !== count) throw new Error(`Incomplete ${stratum}`);
  }
  return inputs.map(input => {
    const label = byId.get(input.id);
    if (!label) throw new Error(`Missing label for ${input.id}`);
    const samples = input.samples.map(([time, latency, errors, cpu, requests]) =>
      ({ time, latency: latency ?? NaN, errors: errors ?? NaN, cpu: cpu ?? NaN, requests }));
    return { ...label, samples };
  });
}
