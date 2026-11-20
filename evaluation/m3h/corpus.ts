import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Episode } from '../m3d/corpus';
import type { Schedule, Status } from './freshness';

type Label = Omit<Episode, 'samples'> & { status: Status; latestMissing: boolean | null };
type Tuple = [string, number | null, number | null, number | null];
export type FreshEpisode = Label & Pick<Episode, 'samples'> & { schedule: Schedule };

const hashes = {
  inputs: 'ab6e82d0a489b7e1c973ed8acd740502e59a52e568c0607ac36dfbbc92627d84',
  labels: 'fb6cdc242b0dac5327cd74ec73bd1918ca70173576b77d3621814e86b7f63def',
  'blind-review': '6f3eb3a3752e0464f0f06af4c2779b5cc4878f986bc9d1f79c5274f08d7f2659',
};
function pinned<T extends { id: string }>(name: keyof typeof hashes): T[] {
  const bytes = readFileSync(new URL(`./v1/${name}.json`, import.meta.url));
  if (createHash('sha256').update(bytes).digest('hex') !== hashes[name]) throw Error(`Changed M3H ${name}`);
  const rows: T[] = JSON.parse(bytes.toString('utf8'));
  if (rows.length !== 72 || new Set(rows.map(r => r.id)).size !== 72) throw Error(`Incomplete M3H ${name}`);
  return rows;
}
export function readCorpus(): FreshEpisode[] {
  const labels = new Map(pinned<Label>('labels').map(r => [r.id, r]));
  const reviews = new Map(pinned<Pick<Label, 'id' | 'primary' | 'status' | 'latestMissing'>>('blind-review').map(r => [r.id, r]));
  return pinned<{ id: string; observations: Tuple[]; schedule: Schedule }>('inputs').map(({ id, schedule, observations }) => {
    const label = labels.get(id);
    const review = reviews.get(id);
    if (!label || !review || review.primary !== label.primary || review.status !== label.status
      || review.latestMissing !== label.latestMissing) throw Error(`Unadjudicated case ${id}`);
    const samples = observations.map(([time, latency, errors, cpu]) => ({
      time, latency: latency ?? NaN, errors: errors ?? NaN, cpu: cpu ?? NaN, requests: NaN,
    }));
    return { ...label, schedule, samples };
  });
}
