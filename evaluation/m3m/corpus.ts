import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Label as KLabel } from '../m3k/corpus';
import type { AuthorityEntry } from '../m3l/checkpoint';
import { simulate, type Command, type Run } from './authority';
import type { Input } from './selector';
import { auditSchedule } from './audit';
import { digest } from '../m3l/checkpoint';

export type Label = KLabel & { complete: boolean };
export type Replay = { id: string; input: Input; witness: (hash: string) => boolean };
export type World = { authorityLog: AuthorityEntry[]; label: Label; run: Run; problems: string[] };
const hashes = {
  inputs: '580b5aa4f9f78efe907669d08fbf1ab11b25c1c58c30bdc2f97107d91296ce88',
  attestations: '4a31c3e3d71b2c443c9eff2230d1edb1c61de2931db3220e206b9aacc84151e6',
  labels: '0cb33f1abb593a7e80fedc696c25916dacc18d09c8368233218a665ca543c283',
  'blind-review': '330d511f76a12f30bc0bed5c6e3bd8c9bccccfe90e5beffd42fdb353dd53baf0'
};
function pinned(file: string, hash: string) {
  const bytes = readFileSync(new URL(file, import.meta.url));
  if (createHash('sha256').update(bytes).digest('hex') !== hash) throw Error('Changed frozen file: ' + file);
  return bytes.toString();
}
export function verifyBaseline() {
  const manifest = pinned(
    './baseline.sha256',
    'e429c5d0430c26badae9fc6364d89274f947d061006eb3a96823901f885eb95f'
  );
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
  const labels = rows<Label>('labels'),
    blind = rows<Pick<Label, 'id' | 'primary' | 'complete' | 'degraded'>>('blind-review');
  const raw = rows<Omit<Replay, 'witness'> & Pick<World, 'authorityLog'> & { schedule: Command[] }>('inputs');
  if ([labels, blind, raw].some((rs) => rs.length !== 64 || new Set(rs.map((r) => r.id)).size !== 64))
    throw Error('Invalid holdout size');
  const worlds = new Map<string, World>();
  const replays = raw.map(({ id, input, authorityLog, schedule }) => {
    const label = labels.find((l) => l.id === id),
      review = blind.find((l) => l.id === id);
    if (
      !label ||
      !review ||
      label.primary !== review.primary ||
      label.complete !== review.complete ||
      label.degraded !== review.degraded
    )
      throw Error('Unresolved review for ' + id);
    const run = simulate(input.registryInput.registry, schedule);
    const issued = new Set(run.seals.map((s) => digest(s.proof)));
    worlds.set(id, {
      authorityLog,
      label,
      run,
      problems: auditSchedule(input.registryInput.registry, schedule, run, authorityLog)
    });
    return { id, input, witness: (hash: string) => issued.has(hash) };
  });
  return { replays, attested: (hash: string) => trust.has(hash), world: (id: string) => worlds.get(id)! };
}
