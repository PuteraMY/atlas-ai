import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { utc } from '../m3i/evidence';
import { digest, type AuthorityEntry, type Statement as ImportStatement } from '../m3l/checkpoint';
import { nodes, witnessVersion, type Node } from '../m3m/authority';
import type { Command, Run } from './storage';

// Independent trace monitor. It derives durability from accepted individual I/O events and models a single
// committed history. No replica snapshot, checksum, candidate certificate or election result is trusted.
export function audit(registry: string, schedule: Command[], run: Run, expected?: AuthorityEntry[]) {
  const problems: string[] = [],
    log: AuthorityEntry[] = [],
    chain: string[] = [],
    emitted: Run['transmissions'] = [],
    certified: Run['seals'] = [];
  const init = () => ({
    up: true,
    disk: true,
    head: 0,
    lock: '',
    buffer: '',
    cache: '',
    stable: '' as string | symbol,
    term: 0,
    owner: ''
  });
  const state = Object.fromEntries(nodes.map((n) => [n, init()])) as Record<Node, ReturnType<typeof init>>;
  let priorSeal: ImportStatement | null = null;
  let term = 0,
    leader = '',
    fence = -Infinity,
    groups: Node[][] = [[...nodes]],
    generation = 0,
    lastIssue = -Infinity;
  type Proposal = Extract<Command, { op: 'seal' | 'append' }>;
  const txs = new Map<
    string,
    { p: Proposal; base: number; alive: boolean; out: boolean; seal?: Run['seals'][number]; commit?: number }
  >();
  const position = (tx: string) =>
    tx === '' ? 0 : chain.indexOf(tx) >= 0 ? chain.indexOf(tx) + 1 : Infinity;
  const reset = (node: Node) => {
    const s = state[node];
    s.buffer = s.cache = '';
    for (const tx of txs.values())
      if (tx.p.leader === node) {
        tx.out = false;
        if (!tx.commit) tx.alive = false;
      }
  };
  const available = (v: Node, l: Node) =>
    state[v].up &&
    state[l].up &&
    state[v].disk &&
    state[l].disk &&
    groups.some((g) => g.includes(v) && g.includes(l));
  function requireRule(ok: boolean, step: number, name: string) {
    if (!ok) problems.push(step + ':' + name);
  }
  if (run.trace.length !== schedule.length) problems.push('missing-transitions');
  for (const [i, c] of schedule.entries()) {
    const e = run.trace[i];
    requireRule(e?.step === i && e?.op === c.op, i, 'transition-identity');
    const external = ['crash', 'restart', 'disk-fail', 'disk-repair', 'network'].includes(c.op);
    if (external) requireRule(e?.accepted === true, i, 'skipped-external-event');
    if (!e?.accepted && !external) continue;
    const at = utc(c.at)!;
    if (c.op === 'network') {
      groups = c.groups;
      continue;
    }
    if (c.op === 'crash' || c.op === 'disk-fail') {
      reset(c.node);
      if (c.op === 'crash') state[c.node].up = false;
      else state[c.node].disk = false;
      continue;
    }
    if (c.op === 'restart' || c.op === 'disk-repair') {
      if (c.op === 'restart') state[c.node].up = true;
      else state[c.node].disk = true;
      continue;
    }
    if (c.op === 'tear' || c.op === 'rollback') {
      const s = state[c.node];
      requireRule(
        (!s.lock || !!s.cache || !!s.buffer || !!s.stable) && s.up && s.disk,
        i,
        'protected-storage'
      );
      s.stable = c.op === 'tear' && (s.cache || s.buffer || s.stable) ? Symbol('torn') : '';
      s.buffer = s.cache = '';
      continue;
    }
    if (c.op === 'elect') {
      const peers = c.voters.map((n) => state[n]),
        highest = Math.max(...peers.map((s) => s.head));
      requireRule(
        new Set(c.voters).size === c.voters.length &&
          c.voters.length >= 2 &&
          c.voters.includes(c.leader) &&
          c.voters.every((n) => available(n, c.leader)) &&
          c.term > term &&
          Number.isSafeInteger(c.term) &&
          highest === chain.length &&
          peers.every((s) => position(s.lock) <= highest) &&
          e.inherited === (chain[highest - 1] ?? null) &&
          e.revision === highest,
        i,
        'election-promoted-uncommitted-or-lost-commit'
      );
      term = c.term;
      leader = c.leader;
      for (const n of c.voters) {
        reset(n);
        Object.assign(state[n], {
          term,
          owner: leader,
          head: highest,
          lock: '',
          stable: '',
          buffer: '',
          cache: ''
        });
      }
      continue;
    }
    if (!('tx' in c)) {
      problems.push('unknown-accepted-operation');
      continue;
    }
    if (c.op === 'append' || c.op === 'seal') {
      for (const other of txs.values())
        if (
          !other.commit &&
          other.p.term === c.term &&
          other.p.leader === c.leader &&
          other.base === state[c.leader].head
        )
          other.alive = false;
      txs.set(c.tx, { p: c, base: state[c.leader].head, alive: true, out: false });
      continue;
    }
    const tx = txs.get(c.tx);
    if (!tx) {
      problems.push('unknown-accepted-tx');
      continue;
    }
    const p = tx.p;
    if (c.op === 'commit') {
      requireRule(
        !tx.commit &&
          tx.alive &&
          term === p.term &&
          leader === p.leader &&
          tx.base === chain.length &&
          new Set(p.voters).size === p.voters.length &&
          p.voters.length >= 2 &&
          p.voters.includes(p.leader) &&
          p.voters.every((n) => {
            const s = state[n];
            return (
              available(n, p.leader) &&
              s.lock === p.tx &&
              s.term === p.term &&
              s.owner === p.leader &&
              s.head <= tx.base
            );
          }),
        i,
        'no-current-durable-majority'
      );
      const cert = run.commits[chain.length];
      const bytes = JSON.stringify({
        registry,
        base: chain.at(-1) ?? null,
        entries: log,
        seal: priorSeal,
        proposal: p
      });
      requireRule(
        cert?.checksum === createHash('sha256').update(bytes).digest('hex'),
        i,
        'checksum-mismatch'
      );
      requireRule(
        cert?.tx === p.tx &&
          cert?.step === i &&
          cert.at === at &&
          cert.base === (chain.at(-1) ?? null) &&
          cert.revision === chain.length + 1 &&
          cert.term === term &&
          cert.leader === leader &&
          isDeepStrictEqual(cert.voters, [...p.voters].sort()),
        i,
        'certificate-metadata'
      );
      chain.push(p.tx);
      tx.commit = chain.length;
      Object.assign(state[p.leader], { head: chain.length, stable: '', buffer: '', cache: '', lock: '' });
      if (p.op === 'append') {
        const issued = utc(p.entry.record.issuedAt),
          effective = utc(p.entry.record.effectiveAt);
        requireRule(
          !Object.hasOwn(p.entry.record, 'arrivedAt') &&
            p.entry.seq === log.length + 1 &&
            issued !== null &&
            effective !== null &&
            issued <= utc(p.at)! &&
            effective > fence,
          i,
          'changed-sealed-prefix'
        );
        log.push(p.entry);
      } else {
        const s = p.statement,
          end = utc(s.through),
          issued = utc(s.issuedAt);
        requireRule(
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
            s.authority === 'synthetic-registry' &&
            s.recipient === 'atlas-receiver' &&
            s.mode === 'effective-finality' &&
            s.count === log.length &&
            s.count <= 4096 &&
            s.root === digest(log) &&
            Number.isSafeInteger(s.generation) &&
            s.generation > generation &&
            issued !== null &&
            end !== null &&
            end >= issued &&
            end - issued <= 60000 &&
            end >= fence &&
            issued === utc(p.at) &&
            issued > lastIssue,
          i,
          'seal-content'
        );
        lastIssue = utc(s.issuedAt)!;
        generation = s.generation;
        fence = end ?? Infinity;
        priorSeal = s;
        tx.seal = {
          step: i,
          at,
          statement: s,
          proof: {
            version: witnessVersion,
            registry,
            ack: digest(s),
            term: p.term,
            leader: p.leader,
            voters: [...p.voters].sort(),
            revision: chain.length
          }
        };
        certified.push(tx.seal);
      }
      continue;
    }
    if (c.op === 'create' || c.op === 'send') {
      requireRule(
        !!tx.seal &&
          available(p.leader, p.leader) &&
          p.term === term &&
          leader === p.leader &&
          (c.op === 'send' || state[p.leader].head === tx.commit),
        i,
        'invalid-publication'
      );
      if (c.op === 'create') tx.out = true;
      else {
        requireRule(tx.out, i, 'send-without-create');
        if (tx.seal)
          emitted.push({
            tx: p.tx,
            proof: tx.seal.proof,
            statement: tx.seal.statement,
            committedAt: tx.seal.at,
            commitStep: tx.seal.step,
            sentAt: at,
            sendStep: i
          });
      }
      continue;
    }
    if (!('node' in c)) {
      problems.push('unrecognized-storage-op');
      continue;
    }
    const n = state[c.node];
    requireRule(
      available(c.node, p.leader) && p.voters.includes(c.node) && n.term <= p.term,
      i,
      'invalid-peer'
    );
    if (c.op === 'install') {
      requireRule(
        !!tx.commit && term === p.term && (n.head === tx.commit || n.lock === p.tx) && n.head <= tx.commit!,
        i,
        'invalid-install'
      );
      if (n.head !== tx.commit)
        Object.assign(n, { head: tx.commit, lock: '', stable: '', buffer: '', cache: '' });
      continue;
    }
    requireRule(tx.alive && !tx.commit && state[p.leader].head === tx.base, i, 'obsolete-draft');
    if (c.op === 'write') {
      requireRule(position(n.lock) <= tx.base && n.head <= tx.base, i, 'lock-overwrite');
      Object.assign(n, { buffer: p.tx, cache: '' });
    }
    if (c.op === 'flush') {
      requireRule(n.buffer === p.tx, i, 'flush-without-buffer');
      n.cache = n.buffer;
      n.buffer = '';
    }
    if (c.op === 'fsync') {
      requireRule(n.cache === p.tx, i, 'fsync-without-cache');
      n.stable = n.cache;
      n.cache = '';
    }
    if (c.op === 'vote') {
      requireRule(n.stable === p.tx && position(n.lock) <= tx.base, i, 'vote-without-fsync');
      Object.assign(n, { lock: p.tx, term: p.term, owner: p.leader, stable: '' });
    }
  }
  if (!isDeepStrictEqual(log, run.committed) || (expected && !isDeepStrictEqual(log, expected)))
    problems.push('final-log-mismatch');
  if (
    chain.length !== run.commits.length ||
    !isDeepStrictEqual(certified, run.seals) ||
    !isDeepStrictEqual(emitted, run.transmissions)
  )
    problems.push('publication-history-mismatch');
  return problems;
}
