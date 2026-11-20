import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Episode } from '../m3d/corpus';

const hashes = {
  inputs: '944b64ef60d25c2e24557375d81ba6f399480f2a67188e790ce4edc7aba4266c',
  labels: 'dc2080f8edb3a99705a997b2bd17e0b7aa9c8e5caf2f23d190c12e1ba01d56e2',
  'blind-review': '14c47608dd493d6dbb0b8177cdf8c3b7cd3533bc5e9d58f69fe5d0fd37112ecb',
};

export function readReviewedEpisodes(directory: URL, digests: typeof hashes, count: number): Episode[] {
  function read<T>(name: keyof typeof hashes): T {
    const bytes = readFileSync(new URL(`${name}.json`, directory));
    if (createHash('sha256').update(bytes).digest('hex') !== digests[name]) throw new Error(`Changed frozen ${name}`);
    return JSON.parse(bytes.toString('utf8'));
  }
  type Tuple = [string, number | null, number | null, number | null];
  const raw = read<{ id: string; observations: Tuple[] }[]>('inputs');
  const labels = read<Omit<Episode, 'samples'>[]>('labels');
  const review = read<{ id: string; primary: string; reason?: string }[]>('blind-review');
  for (const manifest of [raw, labels, review]) {
    if (manifest.length !== count || new Set(manifest.map(e => e.id)).size !== count) throw new Error('Incomplete corpus');
  }
  return raw.map(({ id, observations }) => {
    const label = labels.find(e => e.id === id);
    const blind = review.find(e => e.id === id);
    if (!label || !blind || label.primary !== blind.primary || (label.primary === 'abstain' && label.stratum !== blind.reason)) {
      throw new Error(`Unadjudicated label: ${id}`);
    }
    const samples = observations.map(([time, latency, errors, cpu]) => ({
      time, latency: latency ?? NaN, errors: errors ?? NaN, cpu: cpu ?? NaN, requests: NaN,
    }));
    return { ...label, samples };
  });
}

export function readEpisodes() {
  return readReviewedEpisodes(new URL('./v1/', import.meta.url), hashes, 36);
}
