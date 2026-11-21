import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import type { Label } from '../m3m/corpus';
import { faults, type Episode } from './model';

function pinned(file: string, expected: string) {
  const bytes = readFileSync(new URL(file, import.meta.url));
  if (createHash('sha256').update(bytes).digest('hex') !== expected)
    throw Error('Changed frozen file ' + file);
  return bytes.toString();
}
function checkManifest(file: string, hash: string, base: string) {
  const lines = pinned(file, hash).trim().split('\n');
  return new Map(
    lines.map((line) => {
      const [expected, name] = line.split('  ');
      return [name, pinned(base + name, expected)] as const;
    })
  );
}
export function corpus() {
  checkManifest(
    './baseline.sha256',
    '43ee9bea0e14747e75429925e6875757d9d0310412b8338515e1d1f7bab88075',
    '../../'
  );
  const bytes = checkManifest(
    './v1/SHA256SUMS',
    '57a3dc96f96e2f0e1d6cf733202ffbf80795aa64ca208cd2fbc5fab9c51becd8',
    './v1/'
  );
  const episodes: Episode[] = JSON.parse(bytes.get('inputs.json')!);
  const labels: Label[] = JSON.parse(bytes.get('labels.json')!);
  const blind: Pick<Label, 'id' | 'primary' | 'complete' | 'degraded'>[] = JSON.parse(
    bytes.get('blind-review.json')!
  );
  const publicHashes = new Set<string>(JSON.parse(bytes.get('attestations.json')!));
  const byId = new Map(labels.map((l) => [l.id, l]));
  const clusters = new Map<string, Label[]>();
  for (const l of labels) clusters.set(l.cluster, [...(clusters.get(l.cluster) ?? []), l]);
  for (const rows of [episodes, labels, blind])
    if (rows.length !== 32 || new Set(rows.map((e) => e.id)).size !== 32)
      throw Error('Invalid holdout population');
  if (
    clusters.size !== 16 ||
    [...clusters.values()].some((p) => p.length !== 2 || p[0].stratum !== p[1].stratum)
  )
    throw Error('Unpaired holdout');
  for (const e of episodes) {
    const l = byId.get(e.id),
      b = blind.find((b) => b.id === e.id);
    if (
      !l ||
      !faults.includes(e.fault) ||
      !isDeepStrictEqual(b && [b.primary, b.complete, b.degraded], [l.primary, l.complete, l.degraded])
    )
      throw Error('Unresolved corpus agreement ' + e.id);
  }
  return {
    episodes,
    label: (id: string) => byId.get(id)!,
    attested: (hash: string) => publicHashes.has(hash)
  };
}
