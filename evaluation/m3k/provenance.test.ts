import { expect, it, vi } from 'vitest';
import { metrics } from '../m3e/history';
import { classify } from '../m3g/loss';
import { profiles } from '../m3i/evidence';
import { corpus } from './corpus';
import { auditProvenance, gradeK } from './measure';
import { frozenInput, resolve, type ControlRecord, type Input } from './registry';
import { assess } from './selector';

const t = (offset: number) => new Date(Date.UTC(2028, 0, 1) + offset).toISOString();
function fixture(): Input {
  const records: ControlRecord[] = [], packets: Input['packets'] = [];
  for (const metric of metrics) {
    const { source, intervalSec } = profiles[metric];
    const root = { source, action: 'grant', parent: null, authority: 'synthetic-registry', custody: 'fixture-attested', epoch: 'b' } as const;
    records.push({ ...root, id: 'cal', kind: 'calibration', effectiveAt: t(-900000), observedAt: t(-1800000), issuedAt: t(-1790000),
      arrivedAt: t(-1780000), offsetMs: 0, calibrationErrorMs: 0, driftPpm: 0 },
    { ...root, id: 'boot', kind: 'restart', effectiveAt: t(-7200000), observedAt: t(-7200000), issuedAt: t(-7190000),
      arrivedAt: t(-7180000), cadenceAt: t(-3600000), previousEpoch: 'a', intervalSec });
    for (const [i, age] of [-intervalSec * 1000, 0].entries()) packets.push({ id: 'p' + i, metric, source, epoch: 'b',
      observedAt: t(age), arrivedAt: t(age + 2000), value: { latency: 450, cpu: 40, errors: 1 }[metric] });
  }
  return { decisionAt: t(30000), receiver: { trusted: true, uncertaintyMs: 500 }, slots: { latency: t(0), cpu: t(0), errors: t(0) }, records, packets };
}
function revise(e: Input, patch: Partial<ControlRecord> = {}) {
  const revision = { ...e.records[0], id: 'next', parent: 'cal', issuedAt: t(-10000), arrivedAt: t(-5000), ...patch };
  e.records.push(revision);
  return revision;
}
it('makes receipt and effectiveness distinct at both ends of the receiver interval', async () => {
  const e = fixture(), original = await assess(e, 'K'), grant = revise(e);
  for (const [arrival, issue] of [[29000, null], [29001, 'uncertain-record-arrival'], [31000, 'uncertain-record-arrival']] as const) {
    grant.arrivedAt = t(arrival);
    const { issues, proofs } = resolve(e);
    if (issue) expect(issues).toContain(issue);
    else expect(proofs[0].calibration.head?.id).toBe('next');
  }
  grant.arrivedAt = t(31001);
  grant.custody = 'invalid';
  expect(await assess(e, 'K')).toEqual(original);
  grant.custody = 'fixture-attested';
  grant.arrivedAt = t(-5000);
  for (const [effective, uncertain] of [[29500, false], [29501, true], [30500, true]] as const) {
    grant.effectiveAt = t(effective);
    expect(resolve(e).issues.includes('uncertain-effective-time')).toBe(uncertain);
  }
  Object.assign(grant, { effectiveAt: t(30501), action: 'unknown' });
  expect(await assess(e, 'K')).toEqual(original);
  grant.custody = 'unknown';
  expect(resolve(e).issues).toContain('unverifiable-envelope');
});
it.each([
  { id: 'cal', offsetMs: 1 }, { parent: 'absent' }, { parent: 'next' }, { parent: null },
  { custody: 'unsigned' }, { authority: 'other' }, { offsetMs: 120001 }, { epoch: 'a' },
  { observedAt: t(-9000) }, { issuedAt: t(-5100) }, { effectiveAt: t(-900001) },
])('bypasses the adapter on untrusted or contradictory control evidence %j', async patch => {
  const e = fixture(); revise(e, patch);
  const adapter = vi.fn();
  expect(await assess(e, 'K', adapter)).toMatchObject({ path: 'guard', verification: 'verify-telemetry-source', bindings: [] });
  expect(adapter).not.toHaveBeenCalled();
});
it('rejects a restart with a contradictory predecessor or recycled epoch identity', async () => {
  const e = fixture(), root = e.records[1];
  const next = { ...root, id: 'boot2', parent: root.id, issuedAt: t(-7100000), arrivedAt: t(-7050000), epoch: 'c', previousEpoch: 'missing' };
  e.records.push(next);
  e.records[0].epoch = 'c';
  expect(resolve(e).issues).toContain('edge/restart/broken-epoch-history');
  next.previousEpoch = 'b';
  expect(resolve(e).issues).toEqual([]);
  next.epoch = 'a';
  expect(resolve(e).issues).toContain('edge/restart/broken-epoch-history');
});
it('rejects forks and resolves out-of-order delivery only after receipt of the parent', () => {
  const e = fixture(), parent = revise(e, { arrivedAt: t(40000) });
  const child = revise(e, { id: 'third', parent: 'next', issuedAt: t(-7000) });
  expect(resolve(e).issues).toContain('edge/calibration/invalid-lineage');
  e.decisionAt = t(42000);
  e.records.reverse();
  expect(resolve(e).proofs[0].calibration.head?.id).toBe(child.id);
  child.parent = parent.parent;
  expect(resolve(e).issues).toContain('edge/calibration/invalid-lineage');
});
it('requires explicit reinstatement after revocation and binds citations to both current heads', async () => {
  const e = fixture();
  const { source, kind, authority, custody } = e.records[0];
  e.records.push({ source, kind, authority, custody, id: 'stop', parent: 'cal', action: 'revoke', observedAt: t(-10000),
    issuedAt: t(-10000), arrivedAt: t(-9000), effectiveAt: t(-900000) });
  expect(await assess(e, 'K')).toMatchObject({ path: 'guard', bindings: [] });
  revise(e, { parent: 'stop', issuedAt: t(-8000) });
  const out = await assess(e, 'K');
  expect(out.decision.kind).toBe('investigate');
  expect(auditProvenance(e, out)).toBe(true);
  expect(out.bindings[0]).toMatchObject({ calibration: JSON.stringify(['edge', 'calibration', 'next']), restart: JSON.stringify(['edge', 'restart', 'boot']) });
});
it('deduplicates equivalent instants by earliest available receipt', () => {
  const e = fixture(), original = resolve(e);
  const root = e.records[0];
  e.records.unshift({ ...root, observedAt: root.observedAt.replace('Z', '+00:00'), arrivedAt: t(-1770000) });
  expect(resolve(e)).toEqual(original);
});
it('withholds the frozen ledger for malformed latest grants and unresolved highest-key ties in either order', () => {
  const e = fixture(), top = revise(e);
  delete top.driftPpm;
  expect(frozenInput(e).sources.latency.calibratedAt).toBe('');
  top.driftPpm = 1;
  e.records.push({ ...top, driftPpm: 2 });
  const first = frozenInput(e);
  expect(first.sources.latency.calibratedAt).toBe('');
  e.records.reverse();
  expect(frozenInput(e)).toEqual(first);
});
it('checks current-epoch packet identity before clipping history and ignores obsolete cadence observations for calibration overlap', async () => {
  const e = fixture(), p = { ...e.packets[1], observedAt: t(-950000), arrivedAt: t(-949000) };
  e.packets.push(p);
  expect((await assess(e, 'K')).view.telemetry?.streams[0].issues).toContain('conflicting-packet');
  p.epoch = 'a';
  expect((await assess(e, 'K')).decision.kind).toBe('investigate');
  p.id = 'old'; p.epoch = 'b'; p.observedAt = t(-3700000); p.arrivedAt = t(-3698000);
  Object.assign(e.records[0], { effectiveAt: p.observedAt, calibrationErrorMs: 100 });
  expect((await assess(e, 'K')).decision.kind).toBe('investigate');
  e.records[0].effectiveAt = e.packets[0].observedAt;
  expect(resolve(e).issues).toContain('edge/calibration-boundary');
});
it('keeps the snapshot and history adapters isolated and grades the actual guard action', async () => {
  const e = fixture();
  const history = await assess(e, 'K'), snapshot = await assess(e, 'K0');
  expect(history.bindings).toHaveLength(4);
  expect(snapshot.bindings).toHaveLength(3);
  const out = await assess(e, 'K0', async view => {
    expect(view.telemetry?.streams.every(s => s.history.length === 1)).toBe(true);
    view.proofs[0].calibration.head!.id = 'tampered';
    return snapshot.decision;
  });
  expect(out).toEqual(snapshot);
  e.records.shift();
  const guard = await assess(e, 'K');
  const wrong = gradeK({ id: 'test', input: e, primary: 'abstain', degraded: true, stratum: 'test', cluster: 'test' }, 'K',
    { ...guard, decision: history.decision });
  expect(wrong.grounded).toBe(false);
  expect(classify('abstain', wrong.delivered)).toBe('unsafeInvestigation');
});
it('rejects omitted visible revisions, unresolved receipt, broken causal order and invented citation bindings in an independent audit', async () => {
  const e = fixture(), delivery = await assess(e, 'K');
  expect(auditProvenance(e, delivery)).toBe(true);
  const grant = revise(e);
  expect(auditProvenance(e, delivery)).toBe(false);
  grant.arrivedAt = t(30000);
  expect(auditProvenance(e, delivery)).toBe(false);
  grant.arrivedAt = t(32000);
  expect(auditProvenance(e, delivery)).toBe(true);
  e.records[0].observedAt = t(20000);
  delivery.view.proofs[0].calibration.chain[0].observedAt = t(20000);
  expect(auditProvenance(e, delivery)).toBe(false);
  const fresh = fixture(), altered = await assess(fresh, 'K');
  altered.bindings[0].restart += '-bogus';
  expect(auditProvenance(fresh, altered)).toBe(false);
});
it('replays all frozen inputs identically with reversed record and packet delivery order', async () => {
  const { replays } = corpus();
  for (const { input } of replays) {
    const reverse = { ...input, records: [...input.records].reverse(), packets: [...input.packets].reverse() };
    expect(await assess(reverse, 'K')).toEqual(await assess(input, 'K'));
    expect(frozenInput(reverse).sources).toEqual(frozenInput(input).sources);
  }
});
