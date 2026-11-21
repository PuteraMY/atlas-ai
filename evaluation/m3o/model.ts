import type { AuthorityEntry, Statement } from '../m3l/checkpoint';
import { digest } from '../m3l/checkpoint';
import { witnessVersion, type Node } from '../m3m/authority';
import type { Input } from '../m3n/selector';
import { simulate, type Command } from '../m3n/storage';
import type { Payload } from './wal';

export const faults = [
  'clean',
  'before-write',
  'partial-write',
  'after-write',
  'after-file-fsync',
  'after-rename',
  'after-dir-fsync',
  'minority-vote',
  'after-quorum',
  'before-send',
  'after-send',
  'corrupt-wal',
  'truncate-wal',
  'replay-vote',
  'duplicate-receipt',
  'lost-receipt',
  'reordered-receipt'
] as const;
export type Fault = (typeof faults)[number];
export type Episode = {
  id: string;
  input: Input;
  entries: AuthorityEntry[];
  statement: Statement;
  fault: Fault;
};

export function proposal(episode: Pick<Episode, 'statement' | 'entries'>): Payload {
  const { statement, entries } = episode;
  return {
    registry: statement.registry,
    statement,
    entries,
    tx: 'seal-1',
    proof: {
      version: witnessVersion,
      registry: statement.registry,
      leader: 'a',
      term: 1,
      voters: ['a', 'b'],
      revision: entries.length + 1,
      ack: digest(statement)
    }
  };
}

// Only represent transitions supported by the frozen model. Native post-send file damage has no
// equivalent in M3N. Receipt delivery is independently determined by each arm's identical input.
export function projection(payload: Payload, fault: Fault) {
  const { registry, entries, statement, tx } = payload;
  const at = statement.issuedAt,
    voters: Node[] = ['a', 'b'];
  const leader = { at, voters, leader: 'a' as const, term: 1 };
  const schedule: Command[] = [{ op: 'elect', ...leader }];
  function prepare(id: string, node: Node, count = 4) {
    const stages = ['write', 'flush', 'fsync', 'vote'] as const;
    for (const op of stages.slice(0, count)) schedule.push({ op, at, node, tx: id });
  }
  for (const entry of entries) {
    const id = 'record-' + entry.seq;
    schedule.push({ op: 'append', ...leader, entry, tx: id });
    for (const node of voters) prepare(id, node);
    schedule.push({ op: 'commit', at, tx: id }, { op: 'install', at, tx: id, node: 'b' });
  }
  schedule.push({ op: 'seal', ...leader, tx, statement });
  prepare(tx, 'a');
  const second = {
    'before-write': 0,
    'partial-write': 1,
    'after-write': 2,
    'after-file-fsync': 3,
    'after-rename': 3,
    'after-dir-fsync': 3,
    'minority-vote': 3
  } as const;
  if (Object.hasOwn(second, fault)) {
    prepare(tx, 'b', second[fault as keyof typeof second]);
    if (fault === 'partial-write') schedule.push({ op: 'tear', at, node: 'b' });
    schedule.push({ op: 'crash', at, node: 'a' }, { op: 'restart', at, node: 'a' });
  } else {
    prepare(tx, 'b');
    schedule.push({ op: 'commit', at, tx }, { op: 'install', at, tx, node: 'b' });
    if (fault !== 'after-quorum') schedule.push({ op: 'create', at, tx });
    if (fault !== 'after-quorum' && fault !== 'before-send') schedule.push({ op: 'send', at, tx });
    if (['after-quorum', 'before-send', 'after-send'].includes(fault))
      schedule.push({ op: 'crash', at, node: 'a' }, { op: 'restart', at, node: 'a' });
  }
  return { schedule, run: simulate(registry, schedule) };
}
