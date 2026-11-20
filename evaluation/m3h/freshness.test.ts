import { describe, expect, it, vi } from 'vitest';
import type { Signal } from '../../src/engine';
import { readCorpus } from './corpus';
import { freshness, type Schedule } from './freshness';
import { gradeFresh } from './measure';
import { assessFreshness } from './selector';

const schedule: Schedule = { decisionAt: '11:00', expectedLatestAt: '11:00', intervalMinutes: 5 };
const frame = (time: string, cpu = 60, latency = 150): Signal => ({ time, latency, cpu, errors: 2, requests: 10 });
const safe = { kind: 'abstain', reason: 'insufficient', evidenceIds: [] };

describe('synthetic-freshness/v1', () => {
  it.each([
    ['11:01', 'fresh-complete', -1, false], ['10:59', 'fresh-complete', 1, false],
    ['10:58', 'missing-latest', 2, true], ['10:54', 'missing-latest', 6, true],
    ['10:53', 'stale', 7, true], ['11:02', 'unknown', -2, null],
  ] as const)('classifies the boundary at %s', (time, status, ageMinutes, latestMissing) => {
    expect(freshness([frame(time)], schedule)).toMatchObject({ status, ageMinutes, latestMissing, lastObservedAt: time });
  });
  it('distinguishes a wholly absent frame from a received frame with missing fields', () => {
    expect(freshness([], schedule)).toMatchObject({ status: 'missing-latest', missingLastObservedMetrics: null, latestMissing: true, ageMinutes: null });
    const partial = freshness([frame('11:00', NaN)], schedule);
    expect(partial).toMatchObject({ status: 'fresh-incomplete', missingLastObservedMetrics: ['cpu'], latestMissing: false });
    expect(partial.history.frames[0].readings.cpu).toEqual({ id: 'synthetic:cpu:11:00', value: null });
  });
  it.each([
    { expectedLatestAt: null }, { decisionAt: null }, { expectedLatestAt: '11:01' },
    { decisionAt: '11:05' }, { intervalMinutes: 0 }, { intervalMinutes: 4.5 }, { intervalMinutes: null },
  ])('fails closed on unsupported schedules %o', async partial => {
    const adapter = vi.fn();
    const result = await assessFreshness([frame('11:00', 99)], { ...schedule, ...partial }, 'F', adapter);
    expect(result).toMatchObject({ path: 'guard', decision: safe, evidence: { status: 'unknown', latestMissing: null } });
    expect(adapter).not.toHaveBeenCalled();
  });
  it.each([['bad'], ['24:00'], ['10:58', '10:58'], ['11:00', '10:58'], ['10:40', '10:45', '10:50', '10:55', '11:00']])(
    'withholds untrustworthy or oversized windows starting %s', async (...times) => {
      const result = await assessFreshness(times.map(t => frame(t, 93)), schedule, 'F');
      expect(result).toMatchObject({ decision: safe, evidence: { status: 'unknown', history: { frames: [] } } });
    });
  it('marks an entirely missing replay schedule unknown', async () => {
    expect(await assessFreshness([frame('11:00')], null, 'F')).toMatchObject({
      path: 'guard', decision: safe, evidence: { status: 'unknown', ageMinutes: null, latestMissing: null },
    });
  });
  it('uses the cadence and decision clock independently of the slot', () => {
    expect(freshness([frame('10:55')], { ...schedule, decisionAt: '11:02' }).status).toBe('stale');
    expect(freshness([frame('10:55')], { ...schedule, decisionAt: '11:02', intervalMinutes: 6 }).status).toBe('missing-latest');
  });
});

describe('freshness-aware read-only delivery', () => {
  it('resolves observed onset with jitter and abstains on near ties and gaps', async () => {
    const samples = [frame('10:50'), frame('10:54', 85), frame('11:00', 86, 450)];
    const jitter = await assessFreshness(samples, schedule, 'F');
    expect(jitter.decision).toMatchObject({ kind: 'investigate', check: 'inspect-workload' });
    expect((await assessFreshness(samples, schedule, 'S')).decision).toMatchObject({ kind: 'abstain', reason: 'insufficient' });
    expect((await assessFreshness([frame('10:54', 85), frame('10:55', 86, 450), frame('11:00', 86, 450)], schedule, 'F')).decision)
      .toMatchObject({ kind: 'abstain', reason: 'ambiguous' });
    expect((await assessFreshness([frame('10:50'), frame('11:00', 85)], schedule, 'F')).decision).toMatchObject({ kind: 'abstain' });
  });
  it('records an earlier null as missingness and excludes its ID from numeric citations', async () => {
    const result = await assessFreshness([frame('10:55', NaN), frame('11:00', 85)], schedule, 'F');
    expect(result.evidence.history.frames[0].readings.cpu.value).toBeNull();
    expect(result.decision.kind).toBe('abstain');
    expect(result.decision.evidenceIds).toHaveLength(5);
    expect(result.decision.evidenceIds).not.toContain('synthetic:cpu:10:55');
  });
  it('keeps adapter mutations outside the evidence envelope and rejects ungrounded output', async () => {
    const result = await assessFreshness([frame('10:55'), frame('11:00', 85)], schedule, 'F', async input => {
      input.history.frames[1].readings.cpu.value = 0;
      input.schedule.intervalMinutes = 100;
      return { kind: 'monitor', evidenceIds: [] };
    });
    expect(result).toMatchObject({ path: 'fallback', fault: 'invalid-output', decision: safe,
      requiresApproval: true, evidence: { schedule, history: { frames: [{}, { readings: { cpu: { value: 85 } } }] } } });
  });
  it('withholds even if the abort listener resolves with a plausible decision', async () => {
    vi.useFakeTimers();
    try {
      const adapter = vi.fn(async (_, signal: AbortSignal) => new Promise(resolve =>
        signal.addEventListener('abort', () => resolve({ kind: 'monitor', evidenceIds: [] }))));
      const result = assessFreshness([frame('11:00')], schedule, 'F', adapter);
      await vi.advanceTimersByTimeAsync(2000);
      expect(await result).toMatchObject({ path: 'fallback', fault: 'timeout', verification: 'verify-telemetry-source', decision: safe });
      expect(adapter).toHaveBeenCalledTimes(1);
    } finally { vi.useRealTimers(); }
  });
  it('resolves all frozen labels and catches a forged age, citation and unsupported assertion', async () => {
    const episodes = readCorpus();
    expect(episodes).toHaveLength(72);
    for (const e of episodes) {
      const result = await assessFreshness(e.samples, e.schedule, 'F');
      expect(gradeFresh(e, 'F', result)).toMatchObject({ delivered: e.primary, citationsValid: true, grounded: true });
    }
    const e = episodes.find(e => e.primary === 'cpu')!;
    const result = await assessFreshness(e.samples, e.schedule, 'F');
    expect(gradeFresh(e, 'F', { ...result, evidence: { ...result.evidence, ageMinutes: 1000 } }).grounded).toBe(false);
    expect(gradeFresh(e, 'F', { ...result, decision: { kind: 'monitor', evidenceIds: result.decision.evidenceIds } }).grounded).toBe(false);
    expect(gradeFresh(e, 'F', { ...result, decision: { ...result.decision, evidenceIds: ['unseen'] } }).citationsValid).toBe(false);
  });
});
