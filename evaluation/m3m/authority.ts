import { isDeepStrictEqual } from 'node:util';
import { utc } from '../m3i/evidence';
import { digest, type AuthorityEntry, type Statement } from '../m3l/checkpoint';

export const nodes = ['a', 'b', 'c'] as const;
export type Node = (typeof nodes)[number];
export const witnessVersion = 'synthetic-authority-witness/v1';
export type Proof = {
  version: typeof witnessVersion;
  registry: string;
  term: number;
  leader: Node;
  voters: Node[];
  revision: number;
  ack: string;
};
type Proposal = { at: string; leader: Node; term: number; voters: Node[] };
export type Command =
  | { at: string; op: 'crash' | 'restart'; node: Node }
  | { at: string; op: 'network'; groups: Node[][] }
  | (Proposal &
      ({ op: 'elect' } | { op: 'append'; entry: AuthorityEntry } | { op: 'seal'; statement: Statement }));
type Ledger = {
  revision: number;
  entries: AuthorityEntry[];
  generation: number;
  issued: number;
  fence: number;
};
type Replica = { term: number; leader: Node | null; ledger: Ledger; online: boolean };
export type Issuance = { proof: Proof; statement: Statement; at: number; step: number };
export const positive = (n: unknown): n is number =>
  typeof n === 'number' && Number.isSafeInteger(n) && n > 0;
export function majority(voters: Node[], leader: Node) {
  return (
    Array.isArray(voters) &&
    voters.length >= 2 &&
    voters.length <= nodes.length &&
    new Set(voters).size === voters.length &&
    voters.every((v) => nodes.includes(v)) &&
    voters.includes(leader)
  );
}
const fields = [
  'authority',
  'count',
  'generation',
  'issuedAt',
  'mode',
  'recipient',
  'registry',
  'root',
  'through'
];

// A step models an atomic durable majority transaction; ledger snapshots are immutable after installation.
export function simulate(registry: string, commands: Command[]) {
  const empty: Ledger = { revision: 0, entries: [], generation: 0, issued: -Infinity, fence: -Infinity };
  const replicas = new Map<Node, Replica>(
    nodes.map((n) => [n, { term: 0, leader: null, ledger: empty, online: true }])
  );
  let groups: Node[][] = [[...nodes]],
    previousAt = -Infinity;
  const seals: Issuance[] = [];
  const trace: { step: number; op: Command['op']; accepted: boolean; reason: string }[] = [];
  const committed: AuthorityEntry[] = [];
  const writes: { step: number; term: number; seq: number; effective: number }[] = [];
  function apply(c: Command, at: number, step: number): string {
    if (c.op === 'crash' || c.op === 'restart') {
      const replica = replicas.get(c.node);
      if (!replica) throw Error('Invalid scheduled node');
      replica.online = c.op === 'restart';
      return 'accepted';
    }
    if (c.op === 'network') {
      if (
        !Array.isArray(c.groups) ||
        !c.groups.every((g) => Array.isArray(g) && g.length) ||
        !isDeepStrictEqual(c.groups.flat().sort(), nodes)
      )
        throw Error('Invalid network partition');
      groups = c.groups;
      return 'accepted';
    }
    if (c.op !== 'elect' && c.op !== 'append' && c.op !== 'seal') return 'unknown-command';
    if (!('voters' in c) || !majority(c.voters, c.leader) || !positive(c.term)) return 'invalid-quorum';
    const peers = c.voters.map((n) => replicas.get(n)!);
    if (peers.some((p) => !p.online) || !groups.some((g) => c.voters.every((n) => g.includes(n))))
      return 'unavailable-quorum';
    const leader = replicas.get(c.leader)!;
    let ledger = leader.ledger;
    if (c.op === 'elect') {
      if (peers.some((p) => p.term >= c.term)) return 'fenced-election';
      ledger = peers.reduce(
        (best, p) => (p.ledger.revision > best.revision ? p.ledger : best),
        peers[0].ledger
      );
      if (
        peers.some(
          (p) =>
            p.ledger.revision === ledger.revision &&
            p.ledger !== ledger &&
            !isDeepStrictEqual(p.ledger, ledger)
        )
      )
        return 'forked-ledger';
    } else {
      if (
        leader.term !== c.term ||
        leader.leader !== c.leader ||
        peers.some(
          (p) =>
            p.term > c.term ||
            (p.term === c.term && p.leader !== c.leader) ||
            p.ledger.revision > ledger.revision ||
            (p.ledger.revision === ledger.revision &&
              p.ledger !== ledger &&
              !isDeepStrictEqual(p.ledger, ledger))
        )
      )
        return 'fenced-writer';
      if (c.op === 'append') {
        const issued = utc(c.entry?.record?.issuedAt),
          effective = utc(c.entry?.record?.effectiveAt);
        if (
          !c.entry ||
          c.entry.seq !== ledger.entries.length + 1 ||
          issued === null ||
          effective === null ||
          issued > at ||
          Object.hasOwn(c.entry.record, 'arrivedAt')
        )
          return 'invalid-append';
        if (effective <= ledger.fence) return 'sealed-interval';
        const entry = structuredClone(c.entry);
        ledger = { ...ledger, revision: ledger.revision + 1, entries: [...ledger.entries, entry] };
        committed.push(entry);
        writes.push({ step, term: c.term, seq: entry.seq, effective });
      } else {
        const s = c.statement,
          through = utc(s?.through);
        if (
          !s ||
          typeof registry !== 'string' ||
          !registry.length ||
          ledger.entries.length > 4096 ||
          !isDeepStrictEqual(Object.keys(s).sort(), fields) ||
          s.registry !== registry ||
          s.authority !== 'synthetic-registry' ||
          s.recipient !== 'atlas-receiver' ||
          s.mode !== 'effective-finality' ||
          !positive(s.generation) ||
          s.generation <= ledger.generation ||
          utc(s.issuedAt) !== at ||
          at <= ledger.issued ||
          through === null ||
          through < at ||
          through > at + 60000 ||
          through < ledger.fence ||
          s.count !== ledger.entries.length ||
          s.root !== digest(ledger.entries)
        )
          return 'invalid-seal';
        ledger = {
          ...ledger,
          revision: ledger.revision + 1,
          generation: s.generation,
          issued: at,
          fence: through
        };
      }
    }
    for (const p of peers) Object.assign(p, { term: c.term, leader: c.leader, ledger });
    if (c.op === 'seal') {
      const proof: Proof = {
        version: witnessVersion,
        registry,
        term: c.term,
        leader: c.leader,
        voters: [...c.voters].sort(),
        revision: ledger.revision,
        ack: digest(c.statement)
      };
      seals.push({ proof, statement: structuredClone(c.statement), at, step });
    }
    return 'accepted';
  }
  for (const [step, c] of commands.entries()) {
    const at = utc(c.at);
    if (at === null || at < previousAt) throw Error('Invalid schedule chronology');
    previousAt = at;
    const reason = apply(c, at, step);
    trace.push({ step, op: c.op, accepted: reason === 'accepted', reason });
  }
  return { seals, trace, committed, writes };
}
export type Run = ReturnType<typeof simulate>;

// Recheck safety from the event history, including accepted writes after the last receiver decision.
export function violations(run: Run, expected: AuthorityEntry[]) {
  const problems: string[] = [];
  if (!isDeepStrictEqual(run.committed, expected)) problems.push('authority-log-mismatch');
  if (run.committed.some((e, i) => e.seq !== i + 1)) problems.push('noncontiguous-log');
  for (const seal of run.seals) {
    const s = seal.statement,
      countAtSeal = run.writes.filter((w) => w.step < seal.step).length;
    if (
      countAtSeal !== s.count ||
      digest(expected.slice(0, s.count)) !== s.root ||
      expected.slice(s.count).some((e) => utc(e.record.effectiveAt)! <= utc(s.through)!) ||
      run.writes.some((w) => w.step > seal.step && w.effective <= utc(s.through)!)
    )
      problems.push('broken-fence-at-' + seal.step);
  }
  return problems;
}
