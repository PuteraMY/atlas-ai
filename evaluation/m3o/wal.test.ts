import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { digest, type AuthorityEntry } from '../m3l/checkpoint';
import { runEpisode, runHandoffCut, runPublicationCut } from './harness';
import { proposal, type Fault } from './model';
import { appendWal, damageWal, handoffWal, recoverWal, resendWal, writeWal } from './wal';

const iso = (offset: number) => new Date(Date.UTC(2038, 1, 1) + offset).toISOString();
function entry(seq: number, effective: number): AuthorityEntry {
  return {
    seq,
    record: {
      id: 'entry-' + seq,
      source: 'edge',
      kind: 'calibration',
      action: 'revoke',
      parent: 'previous',
      authority: 'synthetic-registry',
      custody: 'fixture-attested',
      observedAt: iso(0),
      issuedAt: iso(0),
      effectiveAt: iso(effective)
    }
  };
}
function fixture(registry = 'directed-wal-registry') {
  const entries = [entry(1, 0)];
  return proposal({
    entries,
    statement: {
      registry,
      authority: 'synthetic-registry',
      recipient: 'atlas-receiver',
      mode: 'effective-finality',
      count: 1,
      root: digest(entries),
      generation: 1,
      issuedAt: iso(10),
      through: iso(500)
    }
  });
}
const p = fixture();
function withRegistry(test: (dir: string) => void) {
  const dir = mkdtempSync(join(tmpdir(), 'atlas-m3o-test-'));
  try {
    writeWal(dir, p, () => {});
    test(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const cutMatrix: [Fault, boolean, boolean][] = [
  ['before-write', false, false],
  ['partial-write', false, false],
  ['after-write', false, false],
  ['after-file-fsync', false, false],
  ['after-rename', false, false],
  ['after-dir-fsync', false, false],
  ['minority-vote', false, false],
  ['after-quorum', true, false],
  ['before-send', true, false],
  ['after-send', true, true]
];
it.each(cutMatrix)(
  'kills at %s and recovers only published quorum and send evidence',
  async (cut, committed, sent) => {
    const { recovery, checkpoints, killed, recoveryMs } = await runEpisode(p, cut);
    expect(checkpoints.at(-1)).toBe(cut);
    expect(killed).toBe(true);
    expect(recoveryMs).toBeGreaterThan(0);
    expect(recovery.committed).toBe(committed);
    expect(recovery.sent).toBe(sent);
    expect(Boolean(recovery.evidence)).toBe(sent);
    const a = recovery.nodes.find((n) => n.node === 'a')!;
    const b = recovery.nodes.find((n) => n.node === 'b')!;
    expect(a.voteValid).toBe(true);
    expect(a.walBytes).toBeGreaterThan(0);
    const scratchOnly = ['before-write', 'partial-write', 'after-write', 'after-file-fsync'].includes(cut);
    expect(b.walBytes).toBe(scratchOnly ? null : a.walBytes);
    if (cut === 'partial-write') expect(b.scratchBytes).toBe(Math.floor(a.walBytes! / 2));
    else if (cut === 'after-write' || cut === 'after-file-fsync') expect(b.scratchBytes).toBe(a.walBytes);
    else expect(b.scratchBytes).toBeNull();
    expect(b.voteValid).toBe(committed);
    expect(Boolean(b.voteScratchBytes)).toBe(cut === 'minority-vote');
    if (sent) expect(recovery.evidence?.witness).toBe(digest(p.proof));
  },
  30_000
);

it.each(['corrupt-wal', 'truncate-wal', 'replay-vote'] as const)(
  'rejects %s after a successful send and fresh-process recovery',
  async (fault) => {
    const { recovery, checkpoints, killed } = await runEpisode(p, fault);
    expect(killed).toBe(false);
    expect(checkpoints).toContain('after-send');
    expect(recovery.evidence).toBeNull();
    expect(recovery.issues.length).toBeGreaterThan(0);
  },
  30_000
);

it('observes the same transmission independently of the caller’s receipt delivery order or loss', async () => {
  for (const fault of ['clean', 'duplicate-receipt', 'lost-receipt', 'reordered-receipt'] as const) {
    const { recovery, killed } = await runEpisode(p, fault);
    expect(killed).toBe(false);
    expect(recovery.proof).toEqual(p.proof);
    expect(recovery.evidence?.witness).toBe(digest(p.proof));
    expect(recovery.fence).toBe(p.statement.through);
  }
}, 60_000);

it('requires both named WALs, both votes, the commit and the inbox across all 64 publication subsets', () => {
  withRegistry((dir) => {
    const names = ['a/wal', 'a/vote', 'b/wal', 'b/vote', 'commit', 'inbox/send'];
    const originals = names.map((name) => readFileSync(join(dir, name)));
    for (const [index, name] of names.entries()) {
      writeFileSync(join(dir, name + '.unpublished'), originals[index]);
    }
    // Gray-code order exercises addition and removal of one publication at each step.
    for (let i = 0; i < 64; i++) {
      const mask = i ^ (i >> 1);
      for (const [index, name] of names.entries()) {
        const path = join(dir, name);
        if (mask & (1 << index) && !existsSync(path)) writeFileSync(path, originals[index]);
        else if (!(mask & (1 << index))) rmSync(path, { force: true });
      }
      expect(Boolean(recoverWal(dir, p.registry).evidence), 'publication mask ' + mask).toBe(mask === 63);
    }
  });
});

it('retains the old witness and inclusive fence through handoff and enforces the elected writer', () => {
  withRegistry((dir) => {
    const prior = recoverWal(dir, p.registry);
    expect(prior.evidence).not.toBeNull();
    expect(resendWal(dir, p.registry)).toBe(true);
    expect(recoverWal(dir, p.registry).evidence).toEqual(prior.evidence);
    expect(handoffWal(dir, p.registry, 2, 'c', ['c', 'c'])).toBe(false);
    expect(handoffWal(dir, p.registry, 1, 'b', ['b', 'c'])).toBe(false);
    expect(handoffWal(dir, p.registry, 2, 'c', ['b', 'c'])).toBe(true);
    expect(resendWal(dir, p.registry)).toBe(false);
    expect(handoffWal(dir, p.registry, 2, 'a', ['a', 'b'])).toBe(false);
    expect(appendWal(dir, p.registry, 1, 'a', entry(2, 501))).toBe(false);
    expect(appendWal(dir, p.registry, 2, 'a', entry(2, 501))).toBe(false);
    for (const effective of [0, 499, 500])
      expect(appendWal(dir, p.registry, 2, 'c', entry(2, effective))).toBe(false);
    expect(appendWal(dir, p.registry, 2, 'c', entry(1, 501))).toBe(false);
    expect(appendWal(dir, p.registry, 2, 'c', entry(2, 501))).toBe(true);
    expect(appendWal(dir, p.registry, 2, 'c', entry(2, 900))).toBe(false);
    expect(recoverWal(dir, p.registry)).toMatchObject({
      evidence: prior.evidence,
      fence: p.statement.through,
      term: 2,
      leader: 'c',
      entries: [p.entries[0], entry(2, 501)]
    });
  });
});

it('blocks a stale writer after a handoff decision is lost while its votes survive', () => {
  withRegistry((dir) => {
    expect(handoffWal(dir, p.registry, 2, 'b', ['b', 'c'])).toBe(true);
    rmSync(join(dir, 'journal', 'step-1'));
    expect(recoverWal(dir, p.registry)).toMatchObject({
      evidence: null,
      issues: ['invalid-handoff-journal']
    });
    expect(appendWal(dir, p.registry, 1, 'a', entry(2, 501))).toBe(false);
    expect(handoffWal(dir, p.registry, 3, 'c', ['a', 'c'])).toBe(false);
  });
});

it.each(['corrupt-wal', 'truncate-wal', 'replay-vote'] as const)(
  'refuses handoff or resend over %s',
  (fault) => {
    withRegistry((dir) => {
      damageWal(dir, fault);
      expect(handoffWal(dir, p.registry, 2, 'b', ['b', 'c'])).toBe(false);
      expect(resendWal(dir, p.registry)).toBe(false);
      expect(appendWal(dir, p.registry, 1, 'a', entry(2, 501))).toBe(false);
      expect(recoverWal(dir, p.registry).evidence).toBeNull();
    });
  }
);

it('rejects a different registry and an intact marker copied from the wrong publication stage', () => {
  withRegistry((dir) => {
    expect(recoverWal(dir, 'other-registry').evidence).toBeNull();
    writeFileSync(join(dir, 'inbox/send'), readFileSync(join(dir, 'commit')));
    expect(recoverWal(dir, p.registry).evidence).toBeNull();
  });
});

it('rejects validly encoded markers from a different registry and a second initialization in place', () => {
  const second = mkdtempSync(join(tmpdir(), 'atlas-m3o-test-'));
  try {
    writeWal(second, fixture('unrelated-registry'), () => {});
    withRegistry((dir) => {
      expect(() => writeWal(dir, fixture('replacement-registry'), () => {})).toThrow();
      expect(recoverWal(dir, p.registry).evidence?.witness).toBe(digest(p.proof));
      for (const name of ['a/term', 'b/vote', 'commit', 'inbox/send']) {
        const path = join(dir, name);
        const old = readFileSync(path);
        writeFileSync(path, readFileSync(join(second, name)));
        expect(recoverWal(dir, p.registry).evidence, name).toBeNull();
        writeFileSync(path, old);
      }
    });
  } finally {
    rmSync(second, { recursive: true, force: true });
  }
});

const publicationCuts = [
  ['commit-temp-fsync', false, false],
  ['commit-rename', true, false],
  ['inbox-temp-fsync', true, false],
  ['inbox-rename', true, true]
] as const;
it.each(publicationCuts)(
  'directed supplemental SIGKILL at %s distinguishes visible commit and delivery',
  (cut, commit, delivery) => {
    const { killed, checkpoints, recovery } = runPublicationCut(p, cut);
    expect(killed).toBe(true);
    expect(checkpoints.at(-1)).toBe(cut);
    expect(recovery).toMatchObject({
      commitPresent: commit,
      committed: commit,
      sendPresent: delivery,
      sent: delivery
    });
    expect(Boolean(recovery.commitScratchBytes)).toBe(cut === 'commit-temp-fsync');
    expect(Boolean(recovery.sendScratchBytes)).toBe(cut === 'inbox-temp-fsync');
    expect(recovery.voters).toEqual(['a', 'b']);
    expect(Boolean(recovery.evidence)).toBe(delivery);
  },
  30_000
);

const handoffCuts = [
  ['transition-b-vote-temp-fsync', 'old'],
  ['transition-b-vote-rename', 'blocked'],
  ['transition-first-vote', 'blocked'],
  ['transition-c-vote-temp-fsync', 'blocked'],
  ['transition-c-vote-rename', 'blocked'],
  ['transition-quorum-votes', 'blocked'],
  ['transition-journal-temp-fsync', 'blocked'],
  ['transition-journal-rename', 'new'],
  ['transition-published', 'new']
] as const;
it.each(handoffCuts)(
  'directed supplemental SIGKILL at %s validates handoff and fences restarted writers',
  (cut, active) => {
    const { killed, checkpoints, recovery, writes } = runHandoffCut(p, cut, entry(2, 501));
    expect(killed).toBe(true);
    expect(checkpoints.at(-1)).toBe(cut);
    expect(writes).toEqual({
      oldLeader: active === 'old',
      newLeader: active === 'new',
      resend: active === 'old'
    });
    if (active === 'blocked') {
      expect(recovery).toMatchObject({ evidence: null, issues: ['invalid-handoff-journal'] });
    } else {
      expect(recovery.evidence?.witness).toBe(digest(p.proof));
      expect(recovery.term).toBe(active === 'old' ? 1 : 2);
      expect(recovery.fence).toBe(p.statement.through);
    }
  },
  30_000
);

it('hands off a verified unsent commitment without fabricating its first delivery', () => {
  const { recovery, writes } = runHandoffCut(p, 'transition-published', entry(2, 501), 'after-quorum');
  expect(recovery).toMatchObject({
    committed: true,
    sent: false,
    evidence: null,
    sendPresent: false,
    proof: p.proof,
    issues: ['missing-delivery'],
    fence: p.statement.through,
    term: 2,
    leader: 'c'
  });
  expect(writes).toEqual({ oldLeader: false, newLeader: true, resend: false });
}, 30_000);

it('rejects an oversized transition before publishing durable votes or changing the old proof', () => {
  withRegistry((dir) => {
    const before = recoverWal(dir, p.registry);
    const oversized = entry(2, 501);
    oversized.record.id = 'x'.repeat(16 * 1024 * 1024);
    expect(appendWal(dir, p.registry, 1, 'a', oversized)).toBe(false);
    for (const node of ['a', 'b', 'journal']) expect(existsSync(join(dir, node, 'step-1'))).toBe(false);
    expect(recoverWal(dir, p.registry)).toEqual(before);
  });
});
