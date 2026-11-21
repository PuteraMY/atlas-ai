import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, statfsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AuthorityEntry } from '../m3l/checkpoint';
import type { Fault } from './model';
import { damageWal, type Payload, type Recovery } from './wal';

const loader = createRequire(import.meta.url).resolve('tsx');
const worker = fileURLToPath(new URL('./worker.ts', import.meta.url));
const cuts = new Set<string>([
  'before-write',
  'partial-write',
  'after-write',
  'after-file-fsync',
  'after-rename',
  'after-dir-fsync',
  'minority-vote',
  'after-quorum',
  'before-send',
  'after-send'
]);

type Mode = 'write' | 'recover' | 'handoff' | 'try-append';
function start(dir: string, mode: Mode, input: unknown) {
  const child = spawnSync(process.execPath, ['--import', loader, worker, mode], {
    cwd: dir,
    input: JSON.stringify(input),
    encoding: 'utf8',
    timeout: 30_000,
    maxBuffer: 32 * 1024 * 1024
  });
  if (child.error) throw child.error;
  return child;
}

// Linux statfs magic of the actual temporary storage used by both workers.
export function walFilesystem() {
  return '0x' + statfsSync(tmpdir(), { bigint: true }).type.toString(16);
}

function isolated<T>(execute: (dir: string) => T) {
  const dir = mkdtempSync(join(tmpdir(), 'atlas-m3o-'));
  try {
    return execute(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function boundary(child: ReturnType<typeof start>, cut: string | null) {
  const checkpoints = child.stdout.split('\n').filter(Boolean);
  const killed = child.signal === 'SIGKILL';
  if (cut ? !killed || checkpoints.at(-1) !== cut : child.status !== 0) {
    throw Error(
      `WAL writer stopped unexpectedly at ${checkpoints.at(-1)} (${child.signal ?? child.status}): ${child.stderr}`
    );
  }
  return { pid: child.pid, killed, checkpoints };
}

function write(dir: string, payload: Payload, cut: string | null) {
  // Project the authority payload so receiver data and scoring metadata never cross this boundary.
  const { registry, entries, statement, proof, tx } = payload;
  return boundary(start(dir, 'write', { payload: { registry, entries, statement, proof, tx }, cut }), cut);
}

function freshRecovery(dir: string, registry: string, writer: ReturnType<typeof boundary>) {
  // The new interpreter receives only the registry name. Include interpreter launch and exit in latency.
  const begin = performance.now();
  const reader = start(dir, 'recover', { registry });
  const recoveryMs = performance.now() - begin;
  if (reader.status !== 0 || reader.pid === writer.pid) {
    throw Error(`Independent WAL recovery failed (${reader.signal ?? reader.status}): ${reader.stderr}`);
  }
  const recovery: Recovery = JSON.parse(reader.stdout);
  return { recovery, recoveryMs, killed: writer.killed, checkpoints: writer.checkpoints };
}

export async function runEpisode(payload: Payload, fault: Fault) {
  return isolated((dir) => {
    const writer = write(dir, payload, cuts.has(fault) ? fault : null);
    if (fault === 'corrupt-wal' || fault === 'truncate-wal' || fault === 'replay-vote') damageWal(dir, fault);
    const result = freshRecovery(dir, payload.registry, writer);
    return { ...result, checkpoints: result.checkpoints.filter((point) => cuts.has(point)) };
  });
}

// Directed supplemental cuts use independent development fixtures, outside the registered holdout.
type PublishCut = 'commit-temp-fsync' | 'commit-rename' | 'inbox-temp-fsync' | 'inbox-rename';
export function runPublicationCut(payload: Payload, cut: PublishCut) {
  return isolated((dir) => freshRecovery(dir, payload.registry, write(dir, payload, cut)));
}

type HandoffCut =
  | `transition-${'b' | 'c'}-vote-${'temp-fsync' | 'rename'}`
  | 'transition-first-vote'
  | 'transition-quorum-votes'
  | 'transition-journal-temp-fsync'
  | 'transition-journal-rename'
  | 'transition-published';
export function runHandoffCut(
  payload: Payload,
  cut: HandoffCut,
  nextEntry: AuthorityEntry,
  initialCut: 'after-quorum' | null = null
) {
  return isolated((dir) => {
    write(dir, payload, initialCut);
    const registry = payload.registry;
    const election = boundary(start(dir, 'handoff', { registry, cut }), cut);
    const result = freshRecovery(dir, registry, election);
    const probe = start(dir, 'try-append', { registry, entry: nextEntry });
    if (probe.status !== 0) throw Error(`Writer fencing probe failed: ${probe.stderr}`);
    const writes: { oldLeader: boolean; newLeader: boolean; resend: boolean } = JSON.parse(probe.stdout);
    return { ...result, writes };
  });
}
