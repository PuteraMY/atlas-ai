import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Intent } from '../m3d/corpus';
import type { Input } from './evidence';

type Gold = { id: string; primary: Intent; missing: boolean; degraded: boolean };
export type Episode = Gold & { cluster: string; stratum: string; input: Input };
const hashes = {
  inputs: '3b447377481e4e99e946d45747b7d5f53ae05d91fe6c64cfd60ef8dd832dd93e',
  labels: 'ffdace615a2c974f67740c22dbabd8d4ff7e5b87eef80cbffa7c232baa03c0bf',
  'blind-review': 'f0c1d0347236abababf0e5cd5ad8c9dc3374ad8025aa1f8d3286c726dcf05820',
};
function pinned<T extends { id: string }>(key: keyof typeof hashes): T[] {
  const bytes = readFileSync(new URL(`./v1/${key}.json`, import.meta.url));
  if (createHash('sha256').update(bytes).digest('hex') !== hashes[key]) throw Error(`Changed frozen M3I ${key}`);
  const rows: T[] = JSON.parse(bytes.toString('utf8'));
  if (rows.length !== 72 || new Set(rows.map(r => r.id)).size !== 72) throw Error('Incomplete holdout');
  return rows;
}
export function corpus(): Episode[] {
  const labels = new Map(pinned<Omit<Episode, 'input'>>('labels').map(r => [r.id, r]));
  const reviews = new Map(pinned<Gold>('blind-review').map(r => [r.id, r]));
  return pinned<Input & { id: string }>('inputs').map(({ id, decisionAt, slots, packets }) => {
    const label = labels.get(id), review = reviews.get(id);
    if (!label || !review || label.primary !== review.primary || label.missing !== review.missing
      || label.degraded !== review.degraded) throw Error(`Unadjudicated M3I row ${id}`);
    return { ...label, input: { decisionAt, slots, packets } };
  });
}
