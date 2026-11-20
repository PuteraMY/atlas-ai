import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Intent } from '../m3d/corpus';
import type { Input } from './registry';

export type Gold = { id: string; primary: Intent; degraded: boolean };
export type Label = Gold & { stratum: string; cluster: string };
export type Replay = { id: string; input: Input };
export type Episode = Label & Replay;
function digest(bytes: Buffer) { return createHash('sha256').update(bytes).digest('hex'); }

export function verifyBaseline() {
  const manifest = readFileSync(new URL('./baseline.sha256', import.meta.url));
  if (digest(manifest) !== '152ea52d1c257c704f507c6a783a5188ce1bceddcf9b621b3b8ecf4c069e70b3') throw Error('Changed M3J fingerprint manifest');
  for (const line of manifest.toString().trim().split('\n')) {
    const [hash, file] = line.split('  ');
    if (digest(readFileSync(new URL('../../' + file, import.meta.url))) !== hash) throw Error('Frozen M3J dependency changed: ' + file);
  }
}
export function corpus() {
  verifyBaseline();
  const hashes = { inputs: '8eac868e7f1e4147b611f30cd447d2f750c2fab7e20f726e22bc0de912be984b', labels: '1b269eca55a618a1bba5f21c49815de9905a84dc68b870ca75993261840af7ce', 'blind-review': '7e21c33ec62f26d4da35d3f2e7dd2934d3e46adfceb9e80f515888389972e868' };
  function rows<T extends { id: string }>(key: keyof typeof hashes): T[] {
    const bytes = readFileSync(new URL('./v1/' + key + '.json', import.meta.url));
    if (digest(bytes) !== hashes[key]) throw Error('Changed M3K ' + key);
    const values: T[] = JSON.parse(bytes.toString());
    if (values.length !== 64 || new Set(values.map(v => v.id)).size !== 64) throw Error('Incomplete manifest');
    return values;
  }
  const labels = new Map(rows<Label>('labels').map(v => [v.id, v]));
  const review = new Map(rows<Gold>('blind-review').map(v => [v.id, v]));
  const replays = rows<Input & { id: string }>('inputs').map(({ id, receiver, records, packets, decisionAt, slots }) => {
    const label = labels.get(id), second = review.get(id);
    if (!label || !second || label.primary !== second.primary || label.degraded !== second.degraded) throw Error('Review mismatch ' + id);
    return { id, input: { receiver, records, packets, decisionAt, slots } };
  });
  return { replays, labelFor: (id: string) => {
    const label = labels.get(id);
    if (!label) throw Error('Missing grade for ' + id);
    return label;
  } };
}
