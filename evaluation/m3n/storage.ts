import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { utc } from '../m3i/evidence';
import { digest, type AuthorityEntry, type Statement } from '../m3l/checkpoint';
import {
  majority,
  nodes,
  positive,
  witnessVersion,
  simulate as simulateAtomic,
  type Node,
  type Command as Atomic,
  type Proof,
  type Issuance
} from '../m3m/authority';

type Proposal = Extract<Atomic, { op: 'append' | 'seal' }> & { tx: string };
type Local = 'write' | 'flush' | 'fsync' | 'vote' | 'install';
export type Command =
  | Exclude<Atomic, { op: 'append' | 'seal' }>
  | Proposal
  | { op: Local; tx: string; node: Node; at: string }
  | { op: 'commit' | 'create' | 'send'; tx: string; at: string }
  | { op: 'tear' | 'rollback' | 'disk-fail' | 'disk-repair'; node: Node; at: string };
type Head = {
  tx: string | null;
  parent: Head | null;
  revision: number;
  entries: AuthorityEntry[];
  seal?: Statement;
};
type Disk = {
  head: Head;
  term: number;
  owner: Node | null;
  image: Buffer | null;
  voteImage: Buffer | null;
  lock: string | null;
};
type Replica = { disk: Disk; up: boolean; healthy: boolean; buffer: Buffer | null; cache: Buffer | null };
type Draft = {
  proposal: Proposal;
  base: Head;
  bytes: Buffer;
  sum: string;
  active: boolean;
  created: boolean;
  certificate?: Head;
  proof?: Proof;
  commitAt?: number;
  commitStep?: number;
};
export type Transmission = {
  proof: Proof;
  statement: Statement;
  tx: string;
  committedAt: number;
  sentAt: number;
  commitStep: number;
  sendStep: number;
};
export type Transition = {
  step: number;
  op: Command['op'];
  accepted: boolean;
  reason: string;
  revision?: number;
  inherited?: string | null;
};

export function atomicProjection(schedule: Command[]): Atomic[] {
  return schedule.flatMap((c) => {
    if (c.op === 'append' || c.op === 'seal') {
      const { tx, ...projection } = c;
      void tx;
      return [projection as Atomic];
    }
    if (c.op === 'network' || c.op === 'elect' || c.op === 'crash' || c.op === 'restart') return [c];
    return [];
  });
}
export function baseline(registry: string, schedule: Command[]) {
  return simulateAtomic(registry, atomicProjection(schedule));
}
function covers(h: Head, tx: string | null) {
  for (let p: Head | null = h; p; p = p.parent) if (p.tx === tx) return true;
  return false;
}
const sum = (b: Buffer) => createHash('sha256').update(b).digest('hex');
function validPayload(c: Proposal, h: Head, registry: string, at: number) {
  if (c.op === 'append') {
    const e = c.entry,
      o = utc(e?.record?.issuedAt),
      effective = utc(e?.record?.effectiveAt);
    return (
      !!e &&
      e.seq === h.entries.length + 1 &&
      o !== null &&
      o <= at &&
      effective !== null &&
      (!h.seal || effective > utc(h.seal.through)!) &&
      !Object.hasOwn(e.record, 'arrivedAt')
    );
  }
  const s = c.statement,
    end = utc(s?.through);
  return (
    !!s &&
    isDeepStrictEqual(Object.keys(s).sort(), [
      'authority',
      'count',
      'generation',
      'issuedAt',
      'mode',
      'recipient',
      'registry',
      'root',
      'through'
    ]) &&
    !!registry &&
    s.registry === registry &&
    s.mode === 'effective-finality' &&
    s.authority === 'synthetic-registry' &&
    s.recipient === 'atlas-receiver' &&
    s.count === h.entries.length &&
    s.count <= 4096 &&
    s.root === digest(h.entries) &&
    positive(s.generation) &&
    s.generation > (h.seal?.generation ?? 0) &&
    utc(s.issuedAt) === at &&
    end !== null &&
    end >= at &&
    end <= at + 60000 &&
    (!h.seal || (at > utc(h.seal.issuedAt)! && end >= utc(h.seal.through)!))
  );
}

export function simulate(registry: string, schedule: Command[]) {
  const genesis: Head = { tx: null, parent: null, revision: 0, entries: [] };
  const replicas = new Map<Node, Replica>(
    nodes.map((n) => [
      n,
      {
        disk: { head: genesis, term: 0, owner: null, image: null, voteImage: null, lock: null },
        up: true,
        healthy: true,
        buffer: null,
        cache: null
      }
    ])
  );
  const drafts = new Map<string, Draft>(),
    trace: Transition[] = [],
    transmissions: Transmission[] = [],
    committed: AuthorityEntry[] = [],
    seals: Issuance[] = [];
  const commits: {
    tx: string;
    step: number;
    at: number;
    leader: Node;
    term: number;
    revision: number;
    base: string | null;
    voters: Node[];
    checksum: string;
  }[] = [];
  let groups: Node[][] = [[...nodes]],
    electedTerm = 0,
    prev = -Infinity;
  const live = (n: Node) => !!replicas.get(n)?.up && replicas.get(n)!.healthy;
  const connected = (a: Node, b: Node) => groups.some((g) => g.includes(a) && g.includes(b));
  function clearTail(p: Replica) {
    p.buffer = p.cache = p.disk.image = null;
    p.disk.lock = null;
    p.disk.voteImage = null;
  }
  function clearVolatile(n: Node) {
    const p = replicas.get(n)!;
    p.buffer = p.cache = null;
    for (const d of drafts.values())
      if (d.proposal.leader === n) {
        d.created = false;
        if (!d.certificate) d.active = false;
      }
  }
  function apply(c: Command, step: number, at: number): string {
    if (c.op === 'network') {
      if (
        !Array.isArray(c.groups) ||
        !c.groups.every((g) => Array.isArray(g) && g.length) ||
        !isDeepStrictEqual(c.groups.flat().sort(), nodes)
      )
        throw Error('Invalid partition');
      groups = c.groups;
      return 'accepted';
    }
    if ('node' in c && !replicas.has(c.node)) throw Error('Invalid node');
    if (c.op === 'crash' || c.op === 'restart' || c.op === 'disk-fail' || c.op === 'disk-repair') {
      const p = replicas.get(c.node)!;
      if (c.op === 'crash' || c.op === 'disk-fail') clearVolatile(c.node);
      if (c.op === 'crash' || c.op === 'restart') p.up = c.op === 'restart';
      else p.healthy = c.op === 'disk-repair';
      return 'accepted';
    }
    if (c.op === 'tear' || c.op === 'rollback') {
      const p = replicas.get(c.node)!;
      if (!live(c.node) || (p.disk.lock && !p.cache && !p.buffer && !p.disk.image))
        return 'protected-or-unavailable';
      const bytes = p.cache ?? p.buffer ?? p.disk.image;
      p.cache = p.buffer = p.disk.image = null;
      if (c.op === 'tear' && bytes)
        p.disk.image = Buffer.from(bytes.subarray(0, Math.floor(bytes.length / 2)));
      return 'accepted';
    }
    if (c.op === 'elect') {
      if (
        !positive(c.term) ||
        !majority(c.voters, c.leader) ||
        !c.voters.every((n) => live(n) && connected(n, c.leader))
      )
        return 'election-quorum';
      const peers = c.voters.map((n) => replicas.get(n)!);
      if (peers.some((p) => p.disk.term >= c.term)) return 'stale-election';
      const head = peers.map((p) => p.disk.head).reduce((a, b) => (a.revision >= b.revision ? a : b));
      if (peers.some((p) => !covers(head, p.disk.head.tx) || !covers(head, p.disk.lock)))
        return 'unresolved-election-lock';
      for (const n of c.voters) {
        const p = replicas.get(n)!;
        clearVolatile(n);
        clearTail(p);
        Object.assign(p.disk, { head, term: c.term, owner: c.leader });
      }
      electedTerm = c.term;
      trace[step].inherited = head.tx;
      trace[step].revision = head.revision;
      return 'accepted';
    }
    if (!('tx' in c) || typeof c.tx !== 'string' || !c.tx.length) return 'invalid-transaction';
    if (c.op === 'append' || c.op === 'seal') {
      if (drafts.has(c.tx) || !positive(c.term) || !majority(c.voters, c.leader) || !live(c.leader))
        return 'invalid-proposal';
      const disk = replicas.get(c.leader)!.disk;
      if (disk.term !== c.term || disk.owner !== c.leader || !validPayload(c, disk.head, registry, at))
        return 'invalid-payload-or-term';
      // Opening a replacement abandons the old draft; persisted votes must still be resolved.
      for (const old of drafts.values())
        if (
          !old.certificate &&
          old.base === disk.head &&
          old.proposal.term === c.term &&
          old.proposal.leader === c.leader
        )
          old.active = false;
      const proposal = structuredClone(c);
      const bytes = Buffer.from(
        JSON.stringify({
          registry,
          base: disk.head.tx,
          entries: disk.head.entries,
          seal: disk.head.seal ?? null,
          proposal
        })
      );
      drafts.set(c.tx, { proposal, base: disk.head, bytes, sum: sum(bytes), active: true, created: false });
      return 'accepted';
    }
    const d = drafts.get(c.tx);
    if (!d) return 'unknown-transaction';
    const p = d.proposal,
      leader = replicas.get(p.leader)!;
    if (!live(p.leader) || leader.disk.owner !== p.leader || leader.disk.term !== p.term)
      return 'leader-unavailable';
    if (c.op === 'install' || c.op === 'create' || c.op === 'send') {
      const qc = d.certificate;
      if (!qc || p.term !== electedTerm) return 'no-current-certificate';
      if (c.op === 'install') {
        const dest = replicas.get(c.node)!;
        if (
          !p.voters.includes(c.node) ||
          !live(c.node) ||
          !connected(c.node, p.leader) ||
          dest.disk.term > p.term
        )
          return 'install-unavailable';
        if (dest.disk.head === qc) return 'accepted';
        if (dest.disk.lock !== c.tx || !covers(qc, dest.disk.head.tx)) return 'wrong-install-lock';
        clearTail(dest);
        dest.disk.head = qc;
        return 'accepted';
      }
      if (!d.proof || p.op !== 'seal' || (c.op === 'create' && leader.disk.head !== qc))
        return 'not-current-seal';
      if (c.op === 'create') {
        d.created = true;
        return 'accepted';
      }
      if (!d.created) return 'empty-outbox';
      transmissions.push({
        proof: d.proof,
        statement: p.statement,
        tx: c.tx,
        committedAt: d.commitAt!,
        sentAt: at,
        commitStep: d.commitStep!,
        sendStep: step
      });
      return 'accepted';
    }
    if (!d.active || d.certificate || leader.disk.head !== d.base) return 'obsolete-draft';
    function eligible(n: Node) {
      const disk = replicas.get(n)!.disk;
      return (
        live(n) &&
        connected(n, p.leader) &&
        p.voters.includes(n) &&
        disk.term <= p.term &&
        (disk.term < p.term || disk.owner === p.leader) &&
        covers(d!.base, disk.head.tx) &&
        (disk.lock === p.tx || covers(d!.base, disk.lock))
      );
    }
    const intact = (b: Buffer | null) => b !== null && sum(b) === d.sum;
    if (c.op === 'commit') {
      if (
        !p.voters.every(
          (n) => eligible(n) && replicas.get(n)!.disk.lock === c.tx && intact(replicas.get(n)!.disk.voteImage)
        )
      )
        return 'no-durable-quorum';
      const head: Head = {
        tx: c.tx,
        parent: d.base,
        revision: d.base.revision + 1,
        entries: p.op === 'append' ? [...d.base.entries, p.entry] : d.base.entries,
        seal: p.op === 'seal' ? p.statement : d.base.seal
      };
      d.certificate = head;
      d.commitAt = at;
      d.commitStep = step;
      leader.disk.head = head;
      clearTail(leader);
      commits.push({
        tx: c.tx,
        step,
        at,
        leader: p.leader,
        term: p.term,
        revision: head.revision,
        base: d.base.tx,
        voters: [...p.voters].sort(),
        checksum: d.sum
      });
      if (p.op === 'append') committed.push(p.entry);
      else {
        d.proof = {
          version: witnessVersion,
          registry,
          leader: p.leader,
          term: p.term,
          voters: [...p.voters].sort(),
          revision: head.revision,
          ack: digest(p.statement)
        };
        seals.push({ proof: d.proof, statement: p.statement, at, step });
      }
      trace[step].revision = head.revision;
      return 'accepted';
    }
    if (!('node' in c) || !eligible(c.node)) return 'replica-unavailable';
    const replica = replicas.get(c.node)!,
      disk = replica.disk;
    if (c.op === 'write') {
      if (disk.lock === c.tx) return 'already-voted';
      replica.buffer = Buffer.from(d.bytes);
      replica.cache = null;
    } else if (c.op === 'flush' && intact(replica.buffer)) {
      replica.cache = replica.buffer;
      replica.buffer = null;
    } else if (c.op === 'fsync' && intact(replica.cache)) {
      disk.image = replica.cache;
      replica.cache = null;
    } else if (c.op === 'vote' && intact(disk.image)) {
      // The vote durably binds this prepared snapshot; only install/elect can advance a follower's head.
      Object.assign(disk, { term: p.term, owner: p.leader, lock: c.tx, voteImage: disk.image, image: null });
    } else return 'missing-or-damaged-stage';
    return 'accepted';
  }
  for (const [step, c] of schedule.entries()) {
    const at = utc(c.at);
    if (at === null || at < prev) throw Error('Invalid schedule chronology');
    prev = at;
    const event: Transition = { step, op: c.op, accepted: false, reason: '' };
    trace.push(event);
    event.reason = apply(c, step, at);
    event.accepted = event.reason === 'accepted';
  }
  return { trace, commits, committed, seals, transmissions };
}
export type Run = ReturnType<typeof simulate>;
