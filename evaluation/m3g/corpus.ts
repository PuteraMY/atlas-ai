import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Episode, Intent } from '../m3d/corpus';

export type StressEpisode = Episode & { expectedAt: string; reason?: 'ambiguous' | 'insufficient' };
type Label = Omit<StressEpisode, 'samples' | 'expectedAt'>;
type Tuple = [string, number | null, number | null, number | null];
const hashes = {
  inputs: '39c82c65b716760ebd66d232b9882c70f4f3b38c444fde8b021d2a4a73b3ee6c',
  labels: '45ca045afc8e06aef7a37958f061b6538f2846f6daaff09627791835a13d6d22',
  'blind-review': '2eecff94c713919502194512d662485078edb0216e8ee680dfc5ca500b8858b4',
};
function pinned<T>(name: keyof typeof hashes): T {
  const bytes = readFileSync(new URL(`./v1/${name}.json`, import.meta.url));
  if (createHash('sha256').update(bytes).digest('hex') !== hashes[name]) throw new Error(`Changed frozen M3G ${name}`);
  return JSON.parse(bytes.toString('utf8'));
}

export function readStressCorpus(): StressEpisode[] {
  const inputs = pinned<{ id: string; expectedAt: string; observations: Tuple[] }[]>('inputs');
  const labels = pinned<Label[]>('labels');
  const reviews = pinned<{ id: string; primary: Intent; reason?: StressEpisode['reason'] }[]>('blind-review');
  for (const manifest of [inputs, labels, reviews]) {
    if (manifest.length !== 64 || new Set(manifest.map(r => r.id)).size !== 64) throw Error('Expected 64 distinct rows');
  }
  return inputs.map(({ id, expectedAt, observations }) => {
    const label = labels.find(r => r.id === id);
    const review = reviews.find(r => r.id === id);
    if (!label || !review || label.primary !== review.primary || label.reason !== review.reason) throw Error(`Review mismatch: ${id}`);
    const samples = observations.map(([time, latency, errors, cpu]) => ({
      time, latency: latency ?? NaN, errors: errors ?? NaN, cpu: cpu ?? NaN, requests: NaN,
    }));
    return { ...label, expectedAt, samples };
  });
}
