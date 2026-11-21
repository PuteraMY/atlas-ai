import { createHash } from 'node:crypto';
import {
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
  writeSync
} from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual as equal } from 'node:util';
import { utc } from '../m3i/evidence';
import { digest, type AuthorityEntry, type Statement } from '../m3l/checkpoint';
import { majority, nodes, positive, witnessVersion, type Node, type Proof } from '../m3m/authority';
import type { ReceiptEvidence } from '../m3n/selector';

export type Payload = {
  registry: string;
  entries: AuthorityEntry[];
  statement: Statement;
  proof: Proof;
  tx: string;
};
type Observation = {
  node: Node;
  walBytes: number | null;
  scratchBytes: number | null;
  walChecksum: string | null;
  votePresent: boolean;
  voteValid: boolean;
  voteScratchBytes: number | null;
};
export type Recovery = {
  evidence: ReceiptEvidence | null;
  issues: string[];
  nodes: Observation[];
  voters: Node[];
  commitPresent: boolean;
  sendPresent: boolean;
  commitScratchBytes: number | null;
  sendScratchBytes: number | null;
  committed: boolean;
  sent: boolean;
  statement: Statement | null;
  proof: Proof | null;
  entries: AuthorityEntry[];
  fence: string | null;
  term: number;
  leader: Node | null;
  activeVoters: Node[];
  head: string | null;
  transitions: number;
};
const version = 'atlas-synthetic-wal/v1';
const initialVoters: Node[] = ['a', 'b'];
const walLimit = 16 * 1024 * 1024;
const entryLimit = 4096;
const sha = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
const present = (s: unknown): s is string => typeof s === 'string' && s.length > 0;
function requireThat(condition: unknown, reason: string): asserts condition {
  if (!condition) throw new Error(reason);
}
function fields(value: unknown, names: string[]) {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    equal(Object.keys(value).sort(), [...names].sort())
  );
}
function validEntry(entry: AuthorityEntry, seq: number) {
  const record = entry?.record;
  return (
    fields(entry, ['seq', 'record']) &&
    entry.seq === seq &&
    !!record &&
    typeof record === 'object' &&
    !Array.isArray(record) &&
    !Object.hasOwn(record, 'arrivedAt') &&
    utc(record.issuedAt) !== null &&
    utc(record.effectiveAt) !== null
  );
}
function validatePayload(p: Payload, registry: string) {
  requireThat(
    fields(p, ['registry', 'tx', 'entries', 'statement', 'proof']) &&
      present(registry) &&
      p.registry === registry &&
      present(p.tx) &&
      Array.isArray(p.entries) &&
      p.entries.length <= entryLimit,
    'invalid-wal-header'
  );
  const s = p.statement,
    issued = utc(s?.issuedAt),
    through = utc(s?.through);
  requireThat(
    fields(s, [
      'registry',
      'authority',
      'recipient',
      'generation',
      'count',
      'root',
      'issuedAt',
      'through',
      'mode'
    ]) &&
      s.registry === registry &&
      s.authority === 'synthetic-registry' &&
      s.recipient === 'atlas-receiver' &&
      s.generation === 1 &&
      s.mode === 'effective-finality' &&
      s.count === p.entries.length &&
      issued !== null &&
      through !== null &&
      through >= issued &&
      through - issued <= 60_000,
    'invalid-wal-seal'
  );
  for (const [index, entry] of p.entries.entries()) {
    requireThat(validEntry(entry, index + 1) && utc(entry.record.issuedAt)! <= issued, 'invalid-wal-entry');
  }
  requireThat(s.root === digest(p.entries), 'invalid-prefix-root');
  requireThat(
    equal(p.proof, {
      version: witnessVersion,
      registry,
      term: 1,
      leader: 'a',
      voters: initialVoters,
      revision: s.count + 1,
      ack: digest(s)
    }),
    'invalid-seal-proof'
  );
}
function encode(p: Payload) {
  const records = [
    { version, kind: 'header', registry: p.registry, tx: p.tx, term: p.proof.term, leader: p.proof.leader },
    ...p.entries.map((entry) => ({ kind: 'entry', entry })),
    { kind: 'seal', statement: p.statement, proof: p.proof }
  ];
  return Buffer.from(records.map((record) => JSON.stringify(record)).join('\n') + '\n');
}
function decode(bytes: Buffer, registry: string): Payload {
  const lines = bytes.toString('utf8').split('\n');
  requireThat(
    lines.pop() === '' && lines.length >= 2 && lines.length <= entryLimit + 2,
    'invalid-wal-frames'
  );
  const parsed = lines.map((line) => JSON.parse(line));
  const header = parsed[0],
    seal = parsed.at(-1);
  const payload: Payload = {
    registry: header.registry,
    tx: header.tx,
    entries: parsed.slice(1, -1).map((r) => r.entry),
    statement: seal.statement,
    proof: seal.proof
  };
  validatePayload(payload, registry);
  requireThat(bytes.equals(encode(payload)), 'invalid-wal-framing');
  return payload;
}
function syncDirectory(dir: string) {
  const fd = openSync(dir, 'r');
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}
function markerBytes(data: unknown) {
  return Buffer.from(JSON.stringify({ data, hash: digest(data) }) + '\n');
}
function readMarker(file: string) {
  requireThat(statSync(file).size <= walLimit, 'oversize-marker');
  const marker = JSON.parse(readFileSync(file, 'utf8'));
  requireThat(fields(marker, ['data', 'hash']) && marker.hash === digest(marker.data), 'invalid-marker');
  return marker.data;
}
// The parent directories are private and single-writer. Marker names are fixed or locally assigned sequence numbers.
type Checkpoint = (point: string) => void;
function publish(dir: string, name: string, data: unknown, staged?: () => void, renamed?: () => void) {
  const bytes = markerBytes(data);
  requireThat(bytes.length <= walLimit, 'oversize-marker');
  const temp = join(dir, name + '.tmp');
  // A killed serialized writer may have left an unpublished scratch file at this position.
  if (existsSync(temp)) unlinkSync(temp);
  const fd = openSync(temp, 'wx', 0o600);
  try {
    writeFileSync(fd, bytes);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  staged?.();
  renameSync(temp, join(dir, name));
  renamed?.();
  syncDirectory(dir);
}
function termMarker(registry: string, voter: Node) {
  const voting = initialVoters.includes(voter);
  return {
    version,
    kind: 'initial-term',
    registry,
    node: voter,
    term: voting ? 1 : 0,
    leader: voting ? 'a' : null
  };
}
function binding(payload: Payload, checksum: string) {
  return {
    version,
    registry: payload.registry,
    tx: payload.tx,
    checksum,
    ack: payload.proof.ack,
    term: payload.proof.term,
    leader: payload.proof.leader,
    revision: payload.proof.revision,
    witness: digest(payload.proof)
  };
}
type Binding = ReturnType<typeof binding>;
const voteMarker = (b: Binding, node: Node) => ({ ...b, kind: 'vote', node });
function commitMarker(b: Binding, p: Payload) {
  return { ...b, kind: 'commit', voters: p.proof.voters, commitAt: utc(p.statement.issuedAt)! };
}
function sendMarker(b: Binding, p: Payload) {
  return {
    ...b,
    kind: 'delivery',
    recipient: p.statement.recipient,
    commit: digest(commitMarker(b, p)),
    sendAt: utc(p.statement.issuedAt)!
  };
}
function writeAll(fd: number, bytes: Buffer) {
  for (let offset = 0; offset < bytes.length; ) {
    const wrote = writeSync(fd, bytes, offset, bytes.length - offset);
    requireThat(wrote > 0, 'short-wal-write');
    offset += wrote;
  }
}
export function writeWal(dir: string, payload: Payload, checkpoint: (point: string) => void): void {
  const p = structuredClone(payload);
  validatePayload(p, p.registry);
  const bytes = encode(p),
    b = binding(p, sha(bytes));
  requireThat(bytes.length <= walLimit, 'oversize-wal');
  requireThat(equal(decode(bytes, p.registry), p), 'invalid-serialized-payload');
  const markers = [
    ...nodes.map((node) => termMarker(p.registry, node)),
    ...initialVoters.map((node) => voteMarker(b, node)),
    commitMarker(b, p),
    sendMarker(b, p)
  ];
  requireThat(
    markers.every((marker) => markerBytes(marker).length <= walLimit),
    'oversize-marker'
  );
  // An initial writer cannot reinitialize an existing registry, even after a partial write.
  for (const name of [...nodes, 'inbox', 'journal', 'commit', 'commit.tmp']) {
    requireThat(!existsSync(join(dir, name)), 'registry-already-exists');
  }
  for (const name of [...nodes, 'inbox', 'journal']) mkdirSync(join(dir, name), { mode: 0o700 });
  syncDirectory(dir);
  for (const node of nodes) publish(join(dir, node), 'term', termMarker(p.registry, node));
  for (const node of initialVoters) {
    const subdir = join(dir, node),
      temp = join(subdir, 'wal.tmp');
    const cut = (point: string) => {
      if (node === 'b') checkpoint(point);
    };
    cut('before-write');
    const fd = openSync(temp, 'wx', 0o600);
    try {
      const mid = Math.floor(bytes.length / 2);
      writeAll(fd, bytes.subarray(0, mid));
      cut('partial-write');
      writeAll(fd, bytes.subarray(mid));
      cut('after-write');
      fsyncSync(fd);
      cut('after-file-fsync');
    } finally {
      closeSync(fd);
    }
    renameSync(temp, join(subdir, 'wal'));
    cut('after-rename');
    syncDirectory(subdir);
    cut('after-dir-fsync');
    requireThat(readFileSync(join(subdir, 'wal')).equals(bytes), 'replica-readback-failed');
    publish(subdir, 'vote', voteMarker(b, node), () => cut('minority-vote'));
  }
  for (const voter of initialVoters) {
    requireThat(
      equal(readMarker(join(dir, voter, 'term')), termMarker(p.registry, voter)) &&
        sha(readFileSync(join(dir, voter, 'wal'))) === b.checksum &&
        equal(readMarker(join(dir, voter, 'vote')), voteMarker(b, voter)),
      'invalid-quorum'
    );
  }
  publish(
    dir,
    'commit',
    commitMarker(b, p),
    () => checkpoint('commit-temp-fsync'),
    () => checkpoint('commit-rename')
  );
  checkpoint('after-quorum');
  checkpoint('before-send');
  const ready = recoverWal(dir, p.registry);
  requireThat(
    ready.committed &&
      ready.term === b.term &&
      ready.leader === b.leader &&
      ready.head === digest(commitMarker(b, p)) &&
      equal(ready.issues, ['missing-delivery']),
    'unverified-commit'
  );
  // Rename transfers the record into the private receiver inbox. The WALs, votes and quorum decision
  // were directory-synced before this send. Process death can leave a renamed inbox entry visible
  // before its directory fsync returns. Only the later after-send cut includes that final fsync.
  publish(
    join(dir, 'inbox'),
    'send',
    sendMarker(b, p),
    () => checkpoint('inbox-temp-fsync'),
    () => checkpoint('inbox-rename')
  );
  checkpoint('after-send');
}

type Transition = {
  version: string;
  registry: string;
  index: number;
  parent: string;
  term: number;
  leader: Node;
  voters: Node[];
} & ({ kind: 'elect' } | { kind: 'append'; entry: AuthorityEntry });
function validTransition(state: Recovery, registry: string, event: Transition) {
  const keys = ['version', 'registry', 'index', 'parent', 'term', 'leader', 'voters', 'kind'];
  if (event?.kind === 'append') keys.push('entry');
  if (
    !fields(event, keys) ||
    event.version !== version ||
    event.registry !== registry ||
    event.index > entryLimit ||
    event.index !== state.transitions + 1 ||
    event.parent !== state.head ||
    !positive(event.term) ||
    !majority(event.voters, event.leader) ||
    !equal(event.voters, [...event.voters].sort())
  )
    return false;
  if (event.kind === 'elect') return event.term > state.term;
  return (
    event.kind === 'append' &&
    event.term === state.term &&
    event.leader === state.leader &&
    equal(event.voters, state.activeVoters) &&
    state.entries.length < entryLimit &&
    validEntry(event.entry, state.entries.length + 1) &&
    utc(event.entry.record.effectiveAt)! > utc(state.fence)!
  );
}
const transitionVote = (node: Node, event: Transition) => ({ version, kind: 'transition-vote', node, event });
function replayJournal(dir: string, registry: string, state: Recovery) {
  const names = readdirSync(join(dir, 'journal')).filter((n) => !n.endsWith('.tmp'));
  requireThat(names.length <= entryLimit && names.every((n) => /^step-[1-9]\d*$/.test(n)), 'invalid-journal');
  const expectedFiles: Record<Node, string[]> = { a: [], b: [], c: [] };
  for (let index = 1; index <= names.length; index++) {
    const name = `step-${index}`;
    requireThat(names.includes(name), 'journal-gap');
    const event: Transition = readMarker(join(dir, 'journal', name));
    requireThat(validTransition(state, registry, event), 'invalid-transition');
    for (const voter of event.voters) {
      requireThat(
        equal(readMarker(join(dir, voter, name)), transitionVote(voter, event)),
        'invalid-transition-vote'
      );
      expectedFiles[voter].push(name);
    }
    state.term = event.term;
    state.leader = event.leader;
    state.activeVoters = event.voters;
    state.transitions = index;
    state.head = digest(event);
    if (event.kind === 'append') state.entries.push(event.entry);
  }
  // A durable vote without a matching decision leaves an unresolved writer lock.
  for (const node of nodes) {
    const installed = readdirSync(join(dir, node)).filter(
      (n) => n.startsWith('step-') && !n.endsWith('.tmp')
    );
    requireThat(equal(installed.sort(), expectedFiles[node].sort()), 'unresolved-transition-vote');
  }
}
function size(file: string) {
  return statSync(file, { throwIfNoEntry: false })?.size ?? null;
}
export function recoverWal(dir: string, registry: string): Recovery {
  const state: Recovery = {
    evidence: null,
    issues: [],
    nodes: [],
    voters: [],
    commitPresent: existsSync(join(dir, 'commit')),
    sendPresent: existsSync(join(dir, 'inbox', 'send')),
    commitScratchBytes: size(join(dir, 'commit.tmp')),
    sendScratchBytes: size(join(dir, 'inbox', 'send.tmp')),
    committed: false,
    sent: false,
    statement: null,
    proof: null,
    entries: [],
    fence: null,
    term: 0,
    leader: null,
    activeVoters: [],
    head: null,
    transitions: 0
  };
  let source: Payload | undefined, bound: Binding | undefined;
  for (const node of nodes) {
    const subdir = join(dir, node),
      path = join(subdir, 'wal');
    const observation: Observation = {
      node,
      walBytes: size(path),
      scratchBytes: size(join(subdir, 'wal.tmp')),
      walChecksum: null,
      votePresent: existsSync(join(subdir, 'vote')),
      voteValid: false,
      voteScratchBytes: size(join(subdir, 'vote.tmp'))
    };
    state.nodes.push(observation);
    try {
      requireThat(equal(readMarker(join(subdir, 'term')), termMarker(registry, node)), 'term');
      if (!initialVoters.includes(node)) {
        requireThat(!observation.votePresent && observation.walBytes === null, 'unexpected-initial-replica');
        continue;
      }
      requireThat(observation.walBytes !== null && observation.walBytes <= walLimit, 'wal');
      const bytes = readFileSync(path);
      observation.walChecksum = sha(bytes);
      const p = decode(bytes, registry),
        b = binding(p, observation.walChecksum);
      requireThat(equal(readMarker(join(subdir, 'vote')), voteMarker(b, node)), 'vote');
      requireThat(!bound || equal(b, bound), 'divergent-history');
      bound = b;
      source = p;
      observation.voteValid = true;
      state.voters.push(node);
    } catch {
      state.issues.push('unverified-replica-' + node);
    }
  }
  if (state.issues.length || !source || !bound || !equal(state.voters, initialVoters)) {
    state.issues.push('no-verified-quorum');
    return state;
  }
  const commit = commitMarker(bound, source);
  try {
    requireThat(equal(readMarker(join(dir, 'commit')), commit), 'invalid-commit');
  } catch {
    state.issues.push(state.commitPresent ? 'invalid-commit' : 'missing-commit');
    return state;
  }
  state.entries = [...source.entries];
  state.fence = source.statement.through;
  state.statement = source.statement;
  state.proof = source.proof;
  state.term = source.proof.term;
  state.leader = source.proof.leader;
  state.activeVoters = [...state.voters];
  state.head = digest(commit);
  try {
    replayJournal(dir, registry, state);
  } catch {
    state.issues.push('invalid-handoff-journal');
    return state;
  }
  state.committed = true;
  if (!state.sendPresent) {
    state.issues.push('missing-delivery');
    return state;
  }
  const send = sendMarker(bound, source);
  try {
    requireThat(equal(readMarker(join(dir, 'inbox', 'send')), send), 'invalid-delivery');
  } catch {
    state.issues.push('invalid-delivery');
    return state;
  }
  state.sent = true;
  state.evidence = {
    checksum: bound.checksum,
    tx: bound.tx,
    witness: bound.witness,
    revision: bound.revision,
    commitAt: commit.commitAt,
    sendAt: send.sendAt
  };
  return state;
}

function persistTransition(
  dir: string,
  registry: string,
  state: Recovery,
  proposal: Transition,
  checkpoint?: Checkpoint
) {
  const event = structuredClone(proposal);
  const usableCommit =
    state.committed && (state.issues.length === 0 || equal(state.issues, ['missing-delivery']));
  if (!usableCommit || !validTransition(state, registry, event)) return false;
  // Every marker must be readable before any voter takes a durable lock on this proposal.
  const markers = [event, ...event.voters.map((voter) => transitionVote(voter, event))];
  if (
    markers.some((marker) => markerBytes(marker).length > walLimit) ||
    !equal(event, JSON.parse(JSON.stringify(event)))
  ) {
    return false;
  }
  // SIGKILL can expose a valid, renamed authority decision before the old process syncs its
  // directory. Complete those barriers before a dependent voter takes a new durable lock.
  syncDirectory(dir);
  syncDirectory(join(dir, 'journal'));
  const name = `step-${event.index}`;
  for (const [index, voter] of event.voters.entries()) {
    publish(
      join(dir, voter),
      name,
      transitionVote(voter, event),
      () => checkpoint?.(`transition-${voter}-vote-temp-fsync`),
      () => checkpoint?.(`transition-${voter}-vote-rename`)
    );
    if (index === 0) checkpoint?.('transition-first-vote');
  }
  checkpoint?.('transition-quorum-votes');
  for (const voter of event.voters) {
    requireThat(
      equal(readMarker(join(dir, voter, name)), transitionVote(voter, event)),
      'invalid-transition-vote'
    );
  }
  publish(
    join(dir, 'journal'),
    name,
    event,
    () => checkpoint?.('transition-journal-temp-fsync'),
    () => checkpoint?.('transition-journal-rename')
  );
  checkpoint?.('transition-published');
  return true;
}
// Elections and appends are serialized by the harness, as are all writes to this private registry.
export function handoffWal(
  dir: string,
  registry: string,
  term: number,
  leader: Node,
  voters: Node[],
  checkpoint?: Checkpoint
) {
  const state = recoverWal(dir, registry);
  if (!state.head || !majority(voters, leader)) return false;
  const event: Transition = {
    version,
    registry,
    index: state.transitions + 1,
    parent: state.head,
    term,
    leader,
    voters: [...voters].sort(),
    kind: 'elect'
  };
  return persistTransition(dir, registry, state, event, checkpoint);
}
export function appendWal(
  dir: string,
  registry: string,
  term: number,
  leader: Node,
  entry: AuthorityEntry,
  checkpoint?: Checkpoint
) {
  const state = recoverWal(dir, registry);
  if (!state.head) return false;
  const event: Transition = {
    version,
    registry,
    index: state.transitions + 1,
    parent: state.head,
    term,
    leader,
    voters: state.activeVoters,
    kind: 'append',
    entry
  };
  return persistTransition(dir, registry, state, event, checkpoint);
}
export function resendWal(dir: string, registry: string) {
  const state = recoverWal(dir, registry);
  if (!state.evidence || state.proof?.term !== state.term || state.proof.leader !== state.leader)
    return false;
  // Idempotent delivery of the same already-published seal by the original current leader.
  const inbox = join(dir, 'inbox');
  syncDirectory(inbox);
  publish(inbox, 'send', readMarker(join(inbox, 'send')));
  return true;
}
export function damageWal(dir: string, fault: 'corrupt-wal' | 'truncate-wal' | 'replay-vote'): void {
  requireThat((statSync(dir).mode & 0o777) === 0o700, 'expected-private-harness-directory');
  const initial = readMarker(join(dir, 'a', 'term'));
  requireThat(
    present(initial?.registry) && recoverWal(dir, initial.registry).evidence,
    'expected-delivered-registry'
  );
  const replica = join(dir, 'b');
  if (fault === 'replay-vote') {
    publish(replica, 'vote', readMarker(join(dir, 'a', 'vote')));
    return;
  }
  requireThat(fault === 'truncate-wal' || fault === 'corrupt-wal', 'unknown-media-fault');
  const path = join(replica, 'wal'),
    bytes = readFileSync(path);
  if (fault === 'corrupt-wal') bytes[Math.floor(bytes.length / 2)] ^= 1;
  const scratch = join(replica, 'damaged.tmp');
  const fd = openSync(scratch, 'wx', 0o600);
  try {
    writeAll(fd, fault === 'truncate-wal' ? bytes.subarray(0, Math.floor(bytes.length / 2)) : bytes);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  renameSync(scratch, path);
  syncDirectory(replica);
}
