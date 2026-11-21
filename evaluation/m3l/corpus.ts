import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Label as KLabel } from '../m3k/corpus';
import type { AuthorityEntry, Input } from './checkpoint';

export type Label = KLabel & { complete: boolean };
export type Replay = { id: string; input: Input };
export type World = { authorityLog: AuthorityEntry[]; label: Label };
const hashes = { inputs: '412f2474bf6aa13be63610a695db3f88aa92e8c14b2defeae985834173057770', attestations: '06e856ff8bedb1972fe93cede6f8dd67e424ae74a9c8f3aca4460e29b1902e16', labels: '2faccf3fd77dd7ac58be7a7f95e5b5fb9450fb2f39a93f7b284c82db5feff6b7', 'blind-review': '163faf3b307f91f774e856541f6e19159c3ec073b582f27a2e8557ac5bf341e6' };
function pinned(file: string, hash: string) {
  const bytes = readFileSync(new URL(file, import.meta.url));
  if (createHash('sha256').update(bytes).digest('hex') !== hash) throw Error('Changed frozen file: ' + file);
  return bytes.toString();
}
export function verifyBaseline() {
  const manifest = pinned('./baseline.sha256', '28138d91a23cdb100d4a98084bb08775ecc69626b952e1dad1f92036c3320e51');
  for (const line of manifest.trim().split('\n')) {
    const [hash, path] = line.split('  ');
    pinned('../../' + path, hash);
  }
}
function rows<T>(name: keyof typeof hashes): T[] {
  return JSON.parse(pinned('./v1/' + name + '.json', hashes[name]));
}
export function corpus() {
  verifyBaseline();
  const trust = new Set(rows<string>('attestations'));
  const labels = rows<Label>('labels'), blind = rows<Pick<Label,'id'|'primary'|'complete'|'degraded'>>('blind-review');
  const raw = rows<Replay & Pick<World,'authorityLog'>>('inputs');
  if ([labels,blind,raw].some(rs => rs.length !== 64 || new Set(rs.map(r => r.id)).size !== 64)) throw Error('Invalid holdout size');
  const worlds = new Map<string,World>();
  const replays = raw.map(({id, input, authorityLog}) => {
    const label = labels.find(l => l.id === id), review = blind.find(l => l.id === id);
    if (!label || !review || label.primary !== review.primary || label.complete !== review.complete || label.degraded !== review.degraded)
      throw Error('Unresolved review for ' + id);
    worlds.set(id, {authorityLog, label});
    return {id,input};
  });
  return { replays, attested: (hash: string) => trust.has(hash), world: (id: string) => worlds.get(id)! };
}
