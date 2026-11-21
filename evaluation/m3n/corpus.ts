import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Label } from '../m3m/corpus';
import type { AuthorityEntry } from '../m3l/checkpoint';
import { digest } from '../m3l/checkpoint';
import { simulate, baseline, type Command, type Run } from './storage';
import { audit } from './audit';
import type { Input, Lookup, ReceiptEvidence } from './selector';

export type World = {
  run: Run;
  atomic: ReturnType<typeof baseline>;
  authorityLog: AuthorityEntry[];
  label: Label;
  problems: string[];
};
export type Replay = { id: string; input: Input; atomicWitness: (hash: string) => boolean; lookup: Lookup };
const hashes = {
  inputs: '3346012a99481deaa40442588f5dbbc377560f9b90575caecda1b8a4e8cea8d3',
  labels: 'e93589a812f8a7a104580b4e5fce5caa8e402ba3742631128a7c1278fcd27e6d',
  'blind-review': '5ee64ab735cd5b224a70310428a01121e94588f77f863ba7344b3c8c9506adff',
  attestations: '76479cf983acf1103fb84aea927de22e38bd71a6fe1b44af4ff81df8e306f938'
};
function pinned(file: string, hash: string) {
  const bytes = readFileSync(new URL(file, import.meta.url));
  if (createHash('sha256').update(bytes).digest('hex') !== hash) throw Error('Changed frozen file ' + file);
  return bytes.toString();
}
export function verifyBaseline() {
  for (const line of pinned(
    './baseline.sha256',
    '7471a37250e2cb2ae15d8c23db33bd50cea903c03cf012f1f3f4de3826538031'
  )
    .trim()
    .split('\n')) {
    const [hash, file] = line.split('  ');
    pinned('../../' + file, hash);
  }
}
export function deliveryLookup(run: Run): Lookup {
  const records = new Map<string, ReceiptEvidence>();
  for (const send of run.transmissions) {
    const witness = digest(send.proof);
    if (!records.has(witness)) {
      const commit = run.commits.find((c) => c.step === send.commitStep)!;
      records.set(witness, {
        witness,
        tx: send.tx,
        checksum: commit.checksum,
        revision: commit.revision,
        commitAt: send.committedAt,
        sendAt: send.sentAt
      });
    }
  }
  return (hash, deadline) => {
    const record = records.get(hash);
    return record && record.sendAt <= deadline ? { ...record } : undefined;
  };
}
function rows<T>(name: keyof typeof hashes): T[] {
  return JSON.parse(pinned('./v1/' + name + '.json', hashes[name]));
}
export function corpus() {
  verifyBaseline();
  const labels = rows<Label>('labels'),
    blind = rows<Pick<Label, 'id' | 'primary' | 'complete' | 'degraded'>>('blind-review');
  const inputs = rows<{ id: string; input: Input; authorityLog: AuthorityEntry[]; schedule: Command[] }>(
    'inputs'
  );
  if ([inputs, labels, blind].some((l) => l.length !== 64 || new Set(l.map((r) => r.id)).size !== 64))
    throw Error('Invalid holdout size');
  const trust = new Set(rows<string>('attestations')),
    worlds = new Map<string, World>();
  const replays = inputs.map(({ id, input, schedule, authorityLog }) => {
    const label = labels.find((l) => l.id === id),
      review = blind.find((l) => l.id === id);
    if (
      !label ||
      !review ||
      label.primary !== review.primary ||
      label.complete !== review.complete ||
      label.degraded !== review.degraded
    )
      throw Error('Unresolved review ' + id);
    const registry = input.registryInput.registry,
      run = simulate(registry, schedule),
      atomic = baseline(registry, schedule);
    const issued = new Set(atomic.seals.map((s) => digest(s.proof)));
    worlds.set(id, {
      run,
      atomic,
      authorityLog,
      label,
      problems: audit(registry, schedule, run, authorityLog)
    });
    return { id, input, atomicWitness: (h: string) => issued.has(h), lookup: deliveryLookup(run) };
  });
  return { replays, attested: (h: string) => trust.has(h), world: (id: string) => worlds.get(id)! };
}
