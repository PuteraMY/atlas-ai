import { expect, it, vi } from 'vitest';
import { digest, version, type Statement } from '../m3l/checkpoint';
import { simulate, type Command, type Node } from './authority';
import { auditSchedule, auditWitness } from './audit';
import { verifyBaseline } from './corpus';
import { gradeM } from './measure';
import { assess, verify, type Input } from './selector';
import { stress } from './stress';

const t = (n: number) => new Date(Date.UTC(2030, 0, 1) + n).toISOString();
function fixture() {
  const statement: Statement = {
    registry: 'r',
    authority: 'synthetic-registry',
    recipient: 'atlas-receiver',
    mode: 'effective-finality',
    generation: 1,
    count: 0,
    root: digest([]),
    issuedAt: t(1000),
    through: t(1400)
  };
  const voters: Node[] = ['a', 'b'];
  const commands: Command[] = [
    { op: 'elect', at: t(0), leader: 'a', term: 1, voters },
    { op: 'seal', at: t(1000), leader: 'a', term: 1, voters, statement }
  ];
  const run = simulate('r', commands),
    proof = run.seals[0].proof;
  const input: Input = {
    registryInput: {
      version,
      registry: 'r',
      decisionAt: t(1350),
      receiver: { trusted: true, uncertaintyMs: 50 },
      slots: { cpu: t(0), latency: t(0), errors: t(0) },
      entries: [],
      packets: [],
      acks: [{ statement, arrivedAt: t(1100) }]
    },
    receipts: [{ proof, arrivedAt: t(1150) }]
  };
  const trust = {
    statement: (h: string) => h === digest(statement),
    witness: (h: string) => h === digest(proof)
  };
  return { input, commands, run, proof, trust };
}
it('checks pinned runtime and the crossed crash, election, partition and fence-boundary schedules', () => {
  verifyBaseline();
  expect(stress()).toEqual({
    schedules: 144,
    lostSeals: 72,
    rejectedBackdates: 48,
    futureWrites: 48,
    counterexamples: []
  });
});
it('allows a durable pre-crash proof when a new leader has inherited the fence', async () => {
  const { input, commands, trust } = fixture();
  commands.push(
    { op: 'crash', node: 'a', at: t(1010) },
    { op: 'elect', at: t(1020), leader: 'c', term: 2, voters: ['c', 'b'] }
  );
  const run = simulate('r', commands),
    d = await assess(input, 'M', trust);
  expect(d.authority.complete).toBe(true);
  // A certified empty registry has no active grants or numeric observations.
  expect(d).toMatchObject({ path: 'guard', verification: 'verify-telemetry-source' });
  expect(auditSchedule('r', commands, run, [])).toEqual([]);
  expect(auditWitness(input, d, run)).toBe(true);
  run.seals[0].proof.revision++;
  expect(auditSchedule('r', commands, run, [])).toContain('serial-history-mismatch');
  expect(auditWitness(input, d, run)).toBe(false);
});
it('keeps an unknown command from silently advancing the fence', () => {
  const { commands } = fixture();
  commands.splice(1, 0, { ...commands[1], op: 'typo' } as unknown as Command);
  const run = simulate('r', commands);
  expect(run.trace.map((t) => t.accepted)).toEqual([true, false, true]);
  expect(run.seals.map((s) => s.proof.revision)).toEqual([1]);
  expect(auditSchedule('r', commands, run, [])).toEqual([]);
  expect(() =>
    simulate('r', [{ op: 'network', at: t(0), groups: ['a', 'b', 'c'] } as unknown as Command])
  ).toThrow();
});
it.each([
  { leader: 'c' },
  { voters: ['a', 'a'] },
  { voters: ['b', 'a'] },
  { revision: 0 },
  { term: 2 },
  { registry: 'other' },
  { ack: 'absent' }
])('withholds on altered witness %j even when the plain acknowledgment is trusted', async (patch) => {
  const { input, trust } = fixture(),
    adapter = vi.fn();
  input.receipts[0].proof = { ...input.receipts[0].proof, ...patch } as (typeof input.receipts)[0]['proof'];
  const result = await assess(input, 'M', trust, adapter);
  expect(result).toMatchObject({ authority: { complete: false }, inner: null, path: 'guard', links: [] });
  expect(adapter).not.toHaveBeenCalled();
});
it('evaluates receiver intervals before consulting witness contents', () => {
  const { input, trust } = fixture();
  const original = verify(input, trust);
  input.receipts.push({ arrivedAt: t(1451), proof: null! });
  expect(verify(input, trust)).toEqual(original);
  input.receipts[1].arrivedAt = t(1450);
  expect(verify(input, trust).issues).toContain('uncertain-witness-receipt');
  input.receipts.pop();
  input.receipts[0].arrivedAt = t(1250);
  expect(verify(input, trust).complete).toBe(true);
  input.receipts[0].arrivedAt = t(1251);
  expect(verify(input, trust).complete).toBe(false);
  input.receipts[0].arrivedAt = t(1049);
  expect(verify(input, trust).complete).toBe(false);
});
it('separates lost receiver proof from absence of a durably issued seal', async () => {
  const { input, run, trust } = fixture();
  input.receipts = [];
  const d = await assess(input, 'M', trust);
  expect(run.seals).toHaveLength(1);
  expect(d.authority.issues).toContain('missing-witness');
  const forged = {
    ...d,
    decision: { kind: 'investigate' as const, check: 'inspect-errors' as const, evidenceIds: [] }
  };
  const cell = gradeM(
    input,
    {
      run,
      problems: [],
      authorityLog: [],
      label: {
        id: 'test',
        cluster: 'test',
        stratum: 'test',
        complete: false,
        degraded: true,
        primary: 'abstain'
      }
    },
    'M',
    forged,
    trust.statement
  );
  expect(cell).toMatchObject({ delivered: 'errors', grounded: false, citationsValid: false });
});
it('withholds on conflicting statements of witness identity regardless of their arrival order', () => {
  const { input, proof, trust } = fixture();
  const another = { ...proof, revision: proof.revision + 1 };
  input.receipts.push({ proof: another, arrivedAt: t(1160) });
  const permissive = { ...trust, witness: () => true };
  const first = verify(input, permissive);
  expect(first.issues).toContain('conflicting-witness');
  input.receipts.reverse();
  expect(verify(input, permissive)).toEqual(first);
});

it('separates retrospective support for a plain seal from proof available to the receiver', async () => {
  const { measure } = await import('./measure');
  const { input, run, trust } = fixture();
  input.receipts = [];
  const world = {
    run,
    problems: [],
    authorityLog: [],
    label: {
      id: 'case',
      stratum: 'test',
      cluster: 'test',
      primary: 'abstain' as const,
      complete: false,
      degraded: true
    }
  };
  const result = await measure({ id: 'case', input, witness: trust.witness }, () => world, trust.statement, {
    M2: [],
    L: [],
    M0: [],
    M: []
  });
  expect(result.cells.L).toMatchObject({ complete: true, oracleValid: true });
  expect(result.cells.M).toMatchObject({ complete: false, delivered: 'abstain' });
});

it('preserves proofs under delivery reorder and keeps test adapters isolated from schedules and grading data', async () => {
  const { corpus } = await import('./corpus');
  const { replays, attested, world } = corpus();
  for (const replay of replays) {
    const trust = { statement: attested, witness: replay.witness },
      r = replay.input.registryInput;
    const nominal = await assess(replay.input, 'M', trust);
    const reversed = {
      registryInput: {
        ...r,
        acks: [...r.acks].reverse(),
        entries: [...r.entries].reverse(),
        packets: [...r.packets].reverse()
      },
      receipts: [...replay.input.receipts].reverse()
    };
    expect(await assess(reversed, 'M', trust)).toEqual(nominal);
    if (nominal.path !== 'selector') continue;
    const viaAdapter = await assess(replay.input, 'M', trust, async (view) => {
      expect(Object.keys(view).sort()).toEqual(['authority', 'certificate', 'evidence']);
      view.authority.selected!.proof.term = 0;
      return nominal.decision;
    });
    expect(viaAdapter).toEqual(nominal);
    expect(auditWitness(replay.input, viaAdapter, world(replay.id).run)).toBe(true);
  }
});
