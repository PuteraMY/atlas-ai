import { expect, it, vi } from 'vitest';
import { metrics } from '../m3e/history';
import { profiles } from '../m3i/evidence';
import { verifyBaseline } from './corpus';
import { project, type Input, type Ledger } from './evidence';
import { gradeNative, legacyInput } from './measure';
import { assess, choose } from './selector';

const end = Date.UTC(2028, 0, 1);
const stamp = (ms: number) => new Date(end + ms).toISOString();
function fixture(): Input {
  const sources = {} as Input['sources'];
  const slots = {} as Input['slots'];
  const packets: Input['packets'] = [];
  for (const metric of metrics) {
    const { source, intervalSec } = profiles[metric];
    sources[metric] = { source, epoch: 'boot-2', previousEpoch: 'boot-1', startedAt: stamp(-7200000),
      calibratedAt: stamp(-3600000), effectiveAt: stamp(-3600000), offsetMs: 0, calibrationErrorMs: 0, driftPpm: 0, intervalSec };
    slots[metric] = stamp(0);
    for (const [i, age] of [-intervalSec * 1000, 0].entries()) {
      packets.push({ metric, id: metric + i, epoch: 'boot-2', source, observedAt: stamp(age), arrivedAt: stamp(age + 2000),
        value: { latency: 450, errors: 2, cpu: 45 }[metric] });
    }
  }
  return { receiver: { trusted: true, uncertaintyMs: 500 }, decisionAt: stamp(30000), sources, slots, packets };
}
it('pins the original selector and gives frozen comparators only the original contract', () => {
  expect(() => verifyBaseline()).not.toThrow();
  const old = legacyInput(fixture());
  expect(Object.keys(old).sort()).toEqual(['decisionAt', 'packets', 'slots']);
  expect(Object.keys(old.packets[0]).sort()).toEqual(['arrivedAt', 'id', 'metric', 'observedAt', 'source', 'value']);
});
it('corrects offsets and widens event-time error by elapsed time and the drift bound', () => {
  const e = fixture();
  Object.assign(e.sources.latency, { offsetMs: 60000, calibrationErrorMs: 100, driftPpm: 200 });
  e.packets[1].observedAt = stamp(60000);
  const latest = project(e).streams[0].history.at(-1)!;
  expect(latest).toMatchObject({ centerMs: end, errorMs: 820, lowMs: end - 820, highMs: end + 820 });
});
it.each([
  ['intervalSec', '300'], ['intervalSec', 0], ['offsetMs', 120001], ['calibrationErrorMs', -1], ['driftPpm', 201],
  ['calibratedAt', stamp(30000)], ['calibratedAt', stamp(-86400000)], ['effectiveAt', '2027-02-29T00:00:00Z'],
  ['previousEpoch', 'boot-2'], ['epoch', ''], ['source', 'unknown'],
])('rejects malformed or unsupported control-plane %s', async (key, value) => {
  const e = fixture();
  Object.assign(e.sources.cpu, { [key]: value });
  const adapter = vi.fn();
  expect(await assess(e, 'J', adapter)).toMatchObject({ path: 'guard', verification: 'verify-telemetry-source' });
  expect(adapter).not.toHaveBeenCalled();
});
it('evaluates the entire receiver interval at the slot and arrival boundaries', () => {
  const e = fixture();
  e.packets[1].arrivedAt = stamp(29000);
  expect(project(e).streams[0].status).toBe('fresh');
  e.packets[1].arrivedAt = stamp(29001);
  expect(project(e).streams[0].issues).toContain('arrival-uncertain');
  e.packets[1].arrivedAt = stamp(31001);
  e.packets[1].observedAt = 'invalid';
  expect(project(e).streams[0]).toMatchObject({ missingSlot: true, issues: [], age: { minMs: 149500, maxMs: 150500 }, status: 'untrusted' });
  e.decisionAt = stamp(0);
  expect(project(e).streams[0].issues).toContain('invalid-ledger-or-slot');
  e.receiver.trusted = false;
  expect(project(e).streams.every(s => s.status === 'untrusted')).toBe(true);
});
it('discards predecessor packets and isolates history at a cadence change', async () => {
  const e = fixture();
  e.packets.push({ ...e.packets[1], epoch: 'boot-1', value: 0 });
  expect((await assess(e, 'J')).decision.kind).toBe('investigate');
  Object.assign(e.sources.latency, { effectiveAt: stamp(0), intervalSec: 60 } satisfies Partial<Ledger>);
  const short = await assess(e, 'J');
  expect(short.decision).toMatchObject({ kind: 'abstain', reason: 'insufficient' });
  expect(short.view.streams[0].history).toHaveLength(1);
  e.packets[1].epoch = 'unregistered-boot';
  expect((await assess(e, 'J')).path).toBe('guard');
});
it('requires disjoint event time intervals and stops at a straddling cadence boundary', () => {
  const e = fixture();
  e.sources.latency.calibrationErrorMs = 1000;
  e.packets[0].observedAt = stamp(-2000); e.packets[0].arrivedAt = stamp(2000);
  expect(project(e).streams[0].issues).toContain('order-uncertain');
  e.packets.shift(); e.sources.latency.effectiveAt = stamp(0);
  expect(project(e).streams[0].issues).toContain('cadence-boundary');
});
it('collapses retransmissions regardless of array order and rejects contradictions within an epoch', () => {
  const e = fixture(), p = e.packets[1];
  e.packets.push({ ...p, id: 'a' });
  const before = project(e);
  e.packets.reverse();
  expect(project(e)).toEqual(before);
  expect(before.streams[0].history.at(-1)?.packetId).toBe('a');
  e.packets.push({ ...p, value: 0 });
  expect(project(e).streams[0].status).toBe('untrusted');
});
it('retains source provenance and sends history only where the arm can use it', async () => {
  for (const arm of ['J0', 'J'] as const) {
    const result = await assess(fixture(), arm, async v => {
      expect(v.streams.map(s => s.history.length)).toEqual([arm === 'J' ? 2 : 1, 1, 1]);
      return choose(v, arm);
    });
    expect(result.path).toBe('selector');
    expect(result.decision.evidenceIds).toContain(JSON.stringify(['edge', 'boot-2', 'latency1']));
  }
});
it('rejects forged output and keeps adapter mutation outside the delivered view', async () => {
  const result = await assess(fixture(), 'J', async v => {
    v.streams[0].history.length = 0;
    return { kind: 'investigate', check: 'compare-traces', evidenceIds: ['unknown'] };
  });
  expect(result).toMatchObject({ path: 'fallback', fault: 'invalid-output', verification: 'verify-telemetry-source',
    decision: { kind: 'abstain', evidenceIds: [] } });
  expect(result.view.streams[0].history).toHaveLength(2);
});

it('requires a certified latest observation from every source even on a healthy monitor decision', async () => {
  const input = fixture();
  input.packets.forEach(p => { p.value = 0; });
  const e = { id: 'test', primary: 'monitor', cluster: 'pair', stratum: 'test', degraded: false, input } as const;
  const result = await assess(input, 'J');
  expect(gradeNative(e, 'J', result)).toMatchObject({ citationsValid: true, grounded: true });
  result.view.streams[1].history = [];
  expect(gradeNative(e, 'J', result).grounded).toBe(false);
  result.view.streams = [];
  result.decision.evidenceIds = [];
  expect(gradeNative(e, 'J', result).citationsValid).toBe(false);
});
it('keeps overlapping freshness bounds distinct from a known absent slot', () => {
  const e = fixture();
  e.sources.latency.calibrationErrorMs = 1000;
  e.packets[1].observedAt = stamp(-10000);
  expect(project(e).streams[0]).toMatchObject({ status: 'untrusted', missingSlot: null });
  e.packets[1].observedAt = stamp(-11001);
  expect(project(e).streams[0]).toMatchObject({ status: 'missing-slot', missingSlot: true });
});
