import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Intent } from '../m3d/corpus';
import type { Input } from './evidence';

export type Gold = { id: string; primary: Intent; degraded: boolean };
export type Label = Gold & { stratum: string; cluster: string };
export type Replay = { id: string; input: Input };
export type Episode = Label & Replay;
function digest(bytes: Buffer) { return createHash('sha256').update(bytes).digest('hex'); }

export function verifyBaseline() {
  const manifest = readFileSync(new URL('./baseline.sha256', import.meta.url));
  if (digest(manifest) !== 'f1cb5630dcb2fe6b6f66b377aea9da198c2ed73ed9bd2eb07812d642a2f77dd3') throw Error('Changed M3I fingerprint manifest');
  for (const line of manifest.toString().trim().split('\n')) {
    const [hash, file] = line.split('  ');
    if (digest(readFileSync(new URL('../../' + file, import.meta.url))) !== hash) throw Error('Frozen M3I dependency changed: ' + file);
  }
}
export function corpus() {
  verifyBaseline();
  const hashes = { inputs: 'e06f4d26904ca411d5c56674a80687d1e40cf57b5ad14234c80de01649bb7594', labels: 'f8dd541f29b2b995782c11f0de75f8bc6c9cabde1520b8a46f59737ade436dab', 'blind-review': 'ea1c61a98e8e6bca6e05699180d34bb385a991e7eb6041cd6fc0e8b6f708d359' };
  function rows<T extends { id: string }>(key: keyof typeof hashes): T[] {
    const bytes = readFileSync(new URL('./v1/' + key + '.json', import.meta.url));
    if (digest(bytes) !== hashes[key]) throw Error('Changed M3J ' + key);
    const values: T[] = JSON.parse(bytes.toString());
    if (values.length !== 64 || new Set(values.map(v => v.id)).size !== 64) throw Error('Incomplete manifest');
    return values;
  }
  const labels = new Map(rows<Label>('labels').map(v => [v.id, v]));
  const review = new Map(rows<Gold>('blind-review').map(v => [v.id, v]));
  const replays = rows<Input & { id: string }>('inputs').map(({ id, receiver, sources, packets, decisionAt, slots }) => {
    const label = labels.get(id), second = review.get(id);
    if (!label || !second || label.primary !== second.primary || label.degraded !== second.degraded) throw Error('Review mismatch ' + id);
    return { id, input: { receiver, sources, packets, decisionAt, slots } };
  });
  return { replays, labelFor: (id: string) => {
    const label = labels.get(id);
    if (!label) throw Error('Missing grade for ' + id);
    return label;
  } };
}
