import { expect, it, vi } from 'vitest';
import { digest, version, type AuthorityEntry } from '../m3l/checkpoint';
import { audit } from './audit';
import { deliveryLookup, verifyBaseline } from './corpus';
import { assess, type Input } from './selector';
import { simulate, baseline, type Command } from './storage';
import { example, stress } from './stress';

const { at, start, stages, statement, voters } = example();
const step = (n: number) => new Date(Date.parse(at) + n).toISOString();
function append(): Command {
  const entry: AuthorityEntry = {
    seq: 1,
    record: {
      source: 'edge',
      id: 'r',
      parent: 'p',
      kind: 'calibration',
      action: 'revoke',
      authority: 'synthetic-registry',
      custody: 'fixture-attested',
      issuedAt: at,
      effectiveAt: step(5001),
      observedAt: at
    }
  };
  return { op: 'append', at, tx: 'next', leader: 'a', term: 1, voters, entry };
}
function checked(schedule: Command[]) {
  const run = simulate('stress', schedule);
  expect(audit('stress', schedule, run)).toEqual([]);
  return run;
}
it('pins the historical selector and exercises interrupted and generated schedules with positive controls', () => {
  verifyBaseline();
  for (const seed of [34034, 1907])
    expect(stress(seed)).toMatchObject({
      cuts: 26,
      randomSchedules: 512,
      handoffs: 6,
      backdatesRejected: 4,
      laterAppendsCommitted: 2,
      counterexamples: []
    });
});
it.each(['write', 'flush', 'fsync'] as const)('cannot certify %s on two nodes before durable votes', (op) => {
  const schedule = [
    ...start,
    ...stages.slice(0, stages.map((s) => s.op).lastIndexOf(op) + 1),
    ...stages.slice(8)
  ];
  expect(checked(schedule).seals).toEqual([]);
  expect(baseline('stress', schedule).seals).toHaveLength(1);
});
it('does not promote a buffered follower during recovery, and refuses an election with an unresolved lock', () => {
  const uninstalled = [
    ...start,
    ...stages.slice(0, 9),
    append(),
    { op: 'write', at, tx: 'next', node: 'b' }
  ] satisfies Command[];
  const election = { op: 'elect', at, term: 2, leader: 'c', voters: ['c', 'b'] } as const;
  const c: Command = { ...election, voters: [...election.voters] };
  const interrupted: Command[] = [
    ...uninstalled,
    { op: 'crash', at, node: 'b' },
    { op: 'restart', at, node: 'b' },
    c
  ];
  expect(checked(interrupted).trace.at(-1)?.reason).toBe('unresolved-election-lock');
  expect(checked([...interrupted, stages[9], c]).trace.at(-1)).toMatchObject({
    accepted: true,
    revision: 1,
    inherited: 's'
  });
});
it('rolls back a torn unvoted tail without discarding an older durable vote', () => {
  const schedule: Command[] = [
    ...start,
    ...stages.slice(0, 9),
    append(),
    { op: 'write', at, tx: 'next', node: 'b' },
    { op: 'tear', at, node: 'b' },
    { op: 'rollback', at, node: 'b' },
    { op: 'vote', at, node: 'b', tx: 'next' },
    { op: 'rollback', at, node: 'b' },
    stages[9]
  ];
  expect(
    checked(schedule)
      .trace.slice(-5)
      .map((t) => t.accepted)
  ).toEqual([true, true, false, false, true]);
});
it('preserves a created message after a later commit and fences publication on leadership change', () => {
  const more = stages.slice(0, 10).map((c) => ({ ...c, tx: 'next' }));
  const schedule: Command[] = [
    ...start,
    ...stages.slice(0, 11),
    append(),
    ...more,
    stages[11],
    { op: 'elect', at, term: 2, leader: 'b', voters: ['b', 'c'] },
    stages[11]
  ];
  const run = checked(schedule);
  expect(run.commits).toHaveLength(2);
  expect(run.transmissions).toHaveLength(1);
  expect(run.trace.slice(-3).map((t) => t.accepted)).toEqual([true, true, false]);
});
it('detects a forged certificate checksum, skipped crash, and a seal outside the permitted issue horizon', () => {
  const schedule: Command[] = [...start, ...stages, { op: 'crash', at, node: 'a' }];
  const run = checked(schedule);
  run.commits[0].checksum = 'bad';
  run.trace.at(-1)!.accepted = false;
  expect(audit('stress', schedule, run)).toEqual(
    expect.arrayContaining([
      expect.stringContaining('checksum-mismatch'),
      expect.stringContaining('skipped-external-event')
    ])
  );
  const proposal = schedule[1];
  if (proposal.op !== 'seal') throw Error('fixture');
  const changed: Command[] = [
    schedule[0],
    { ...proposal, statement: { ...statement, through: step(60001) } },
    ...schedule.slice(2)
  ];
  expect(audit('stress', changed, run)).toContainEqual(expect.stringContaining('seal-content'));
});
it('enforces the arrival bound on each copy and preserves an earlier transmission across a crash', async () => {
  const schedule: Command[] = [
    ...start,
    ...stages.slice(0, 11),
    { op: 'send', tx: 's', at: step(100) },
    { op: 'crash', node: 'a', at: step(101) }
  ];
  const run = checked(schedule),
    proof = run.seals[0].proof,
    lookup = deliveryLookup(run);
  const input: Input = {
    registryInput: {
      version,
      registry: 'stress',
      decisionAt: step(350),
      receiver: { trusted: true, uncertaintyMs: 50 },
      slots: { cpu: at, latency: at, errors: at },
      entries: [],
      packets: [],
      acks: [{ statement, arrivedAt: step(150) }]
    },
    receipts: [{ proof, arrivedAt: step(150) }]
  };
  const trust = (h: string) => h === digest(statement),
    adapter = vi.fn();
  const accepted = await assess(input, 'N', trust, lookup, adapter);
  expect(accepted.complete).toBe(true);
  expect(accepted.durability[0]).toMatchObject({ tx: 's', checksum: run.commits[0].checksum });
  for (const arrival of [149, 260]) {
    const bad = await assess(
      { ...input, receipts: [...input.receipts, { proof, arrivedAt: step(arrival) }] },
      'N',
      trust,
      lookup,
      adapter
    );
    expect(bad).toMatchObject({ complete: false, path: 'guard', links: [], durability: [] });
  }
  const valid = accepted.durability[0];
  for (const corrupt of [{ sendAt: NaN }, { commitAt: Infinity }, { checksum: 'truncated' }, { tx: '' }]) {
    const bad = await assess(input, 'N', trust, () => ({ ...valid, ...corrupt }), adapter);
    expect(bad).toMatchObject({ complete: false, path: 'guard', links: [] });
  }
  expect(adapter).not.toHaveBeenCalled();
});
