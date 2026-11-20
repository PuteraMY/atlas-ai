import { describe, expect, it, vi } from 'vitest';
import { ruleDiagnosis } from '../../src/diagnostics';
import { generateTelemetry, incidentThresholds, type Signal } from '../../src/engine';
import { loadCorpus as m3dCorpus } from '../m3d/corpus';
import { assessHistory } from './assessment';
import { auditDecision, matchesSource } from './audit';
import { evaluateHistory } from './benchmark';
import { readEpisodes } from './corpus';
import { buildHistory, historyDecision, metrics } from './history';

const episodes = readEpisodes();
const episode = (id: string) => episodes.find(e => e.id === id)!;

describe('history-v1 privacy and provenance', () => {
  it('keeps a bounded, allowlisted, source-scoped history and explicit missing markers', () => {
    const samples = generateTelemetry('errors').map(s => ({ ...s, extra: 'internal context' }));
    samples[10].cpu = NaN;
    const view = buildHistory(samples);
    expect(view.version).toBe('synthetic-history/v1');
    expect(view.source).toBe('synthetic-telemetry');
    expect(view.frames).toHaveLength(4);
    expect(view.frames[2].readings.cpu).toEqual({ id: 'synthetic:cpu:09:50', value: null });
    for (const [i, frame] of view.frames.entries()) {
      const raw = samples[i + 8];
      expect(frame.observedAt).toBe(raw.time);
      for (const m of metrics) {
        expect(view.thresholds[m]).toEqual({ value: incidentThresholds[m], unit: m === 'latency' ? 'ms' : '%' });
        expect(frame.readings[m]).toEqual({ id: `synthetic:${m}:${raw.time}`, value: Number.isFinite(raw[m]) ? raw[m] : null });
      }
    }
    expect(matchesSource(samples, view)).toBe(true);
    const altered = structuredClone(view);
    altered.frames[0].readings.cpu.value = 99;
    expect(matchesSource(samples, altered)).toBe(false);
    expect(JSON.stringify(view)).not.toMatch(/requests|extra|internal context|cluster|stratum|primary/);
    expect(() => buildHistory([{ ...samples[0], time: 'arbitrary metadata' }])).toThrow(/clock/);
    expect(() => buildHistory([samples[1], samples[0]])).toThrow(/ascending/);
    expect(() => buildHistory([samples[0], samples[0]])).toThrow(/ascending/);
  });

  it('keeps new episodes distinct and preserves all six matched endpoint clusters', () => {
    const fingerprint = (samples: Signal[]) => JSON.stringify(samples.map(s => [s.time, s.latency, s.errors, s.cpu]));
    const development = ['healthy', 'latency', 'errors', 'saturation'] as const;
    const prior = new Set([...m3dCorpus().map(e => fingerprint(e.samples)), ...development.map(s => fingerprint(generateTelemetry(s)))]);
    const fingerprints = episodes.map(e => fingerprint(e.samples));
    expect(new Set(fingerprints).size).toBe(36);
    expect(fingerprints.some(f => prior.has(f))).toBe(false);
    const multi = episodes.filter(e => e.stratum === 'multi');
    for (const cluster of new Set(multi.map(e => e.cluster))) {
      const members = multi.filter(e => e.cluster === cluster);
      expect(members).toHaveLength(2);
      expect(members[0].samples.at(-1)).toEqual(members[1].samples.at(-1));
      expect(members[0].primary).not.toBe(members[1].primary);
    }
  });
});

describe('delivered decisions and independent validation', () => {
  it.each(episodes)('meets the independently reviewed objective on $id', async e => {
    const actual = await assessHistory(e.samples);
    expect(actual.mode).toBe('history');
    if (actual.mode !== 'history') throw Error('Unexpected fallback');
    const decision = actual.decision;
    const intents = { 'compare-traces': 'latency', 'inspect-errors': 'errors', 'inspect-workload': 'cpu' };
    expect(decision.kind === 'investigate' ? intents[decision.check] : decision.kind).toBe(e.primary);
    if (decision.kind === 'abstain') expect(decision.reason).toBe(e.stratum);
    expect(auditDecision(e.samples, decision)).toEqual({ citationsValid: true, grounded: true });
  });

  it('delivers explicit abstention on an empty window without fabricating citations', async () => {
    expect(await assessHistory([])).toEqual({
      mode: 'history', requiresApproval: true, decision: { kind: 'abstain', reason: 'insufficient', evidenceIds: [] },
    });
  });

  it('rejects secondary checks, incorrect abstention reasons, changed citations and adapter-owned text', async () => {
    const e = episode('h13');
    const decision = historyDecision(buildHistory(e.samples));
    expect(decision.kind).toBe('investigate');
    const invalid = [
      { ...decision, check: 'compare-traces' },
      { ...decision, evidenceIds: decision.evidenceIds.slice(1) },
      { ...decision, evidenceIds: [...decision.evidenceIds, decision.evidenceIds[0]] },
      { ...decision, evidenceIds: ['unknown'] },
      { kind: 'abstain', reason: 'ambiguous', evidenceIds: decision.evidenceIds },
      { ...decision, note: 'unverified text' }, null, () => 42,
      Object.assign([], decision),
      { ...decision, evidenceIds: Object.assign([...decision.evidenceIds], { extra: 'unexpected' }) },
    ];
    for (const candidate of invalid) {
      expect(await assessHistory(e.samples, async () => candidate)).toEqual({
        mode: 'fallback', reason: 'invalid-output', baseline: ruleDiagnosis(e.samples),
      });
    }
  });

  it('keeps raw signals independent of injected mutations', async () => {
    const samples = episode('h13').samples;
    const saved = structuredClone(samples);
    const response = await assessHistory(samples, async h => {
      for (const frame of h.frames) frame.readings.cpu.value = 0;
      return historyDecision(h);
    });
    expect(response.mode).toBe('fallback');
    expect(samples).toEqual(saved);
  });

  it('binds verification and fault recovery to the measurements available at dispatch', async () => {
    const samples = structuredClone(episode('h13').samples);
    const original = ruleDiagnosis(samples);
    const normal = assessHistory(samples);
    const failing = assessHistory(samples, async () => { throw new Error('failure'); });
    samples.at(-1)!.cpu = 0;
    expect((await normal).mode).toBe('history');
    expect(await failing).toEqual({ mode: 'fallback', reason: 'provider-error', baseline: original });
  });

  it('rearms an early timer callback until the monotonic deadline is reached', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const now = vi.spyOn(performance, 'now').mockReturnValue(0);
    try {
      const samples = episode('h13').samples;
      const aborted = vi.fn();
      const pending = assessHistory(samples, (_, signal) => new Promise(() => signal.addEventListener('abort', aborted)));
      now.mockReturnValue(1998.9);
      await vi.advanceTimersByTimeAsync(2000);
      expect(aborted).not.toHaveBeenCalled();
      now.mockReturnValue(2000);
      await vi.advanceTimersByTimeAsync(2);
      expect(aborted).toHaveBeenCalledOnce();
      expect(await pending).toEqual({ mode: 'fallback', reason: 'timeout', baseline: ruleDiagnosis(samples) });
    } finally {
      now.mockRestore();
      vi.useRealTimers();
    }
  });

  it('restores exact M2 on a deadline even if the adapter settles in its abort listener', async () => {
    vi.useFakeTimers();
    try {
      const samples = episode('h13').samples;
      const pending = assessHistory(samples, (h, signal) => new Promise(resolve => {
        signal.addEventListener('abort', () => resolve(historyDecision(h)));
      }));
      await vi.advanceTimersByTimeAsync(2000);
      expect(await pending).toEqual({ mode: 'fallback', reason: 'timeout', baseline: ruleDiagnosis(samples) });
    } finally {
      vi.useRealTimers();
    }
  });
});

it('scores delivered decisions, executes all faults, and keeps paired denominators fixed', async () => {
  vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] });
  try {
    const pending = evaluateHistory();
    await vi.runAllTimersAsync();
    const r = await pending;
    expect(r.engineeringPassed).toBe(true);
    expect(r.researchPassed).toBe(true);
    expect(r.rows).toHaveLength(36);
    expect(r.probes).toHaveLength(73);
    expect(r.probes.at(-1)).toMatchObject({ passed: true, calls: 1, elapsedMs: 2000, cancelled: true });
    expect(r.summary.history.abstention).toMatchObject({ tp: 12, fp: 0, fn: 0, validAmbiguous: 6, validInsufficient: 6 });
    expect(r.summary.m2.abstention.validInsufficient).toBe(2);
    expect(r.summary.m2.falseInvestigation.numerator).toBeGreaterThan(0);
    expect(r.summary.history.falseInvestigation).toEqual({ numerator: 0, denominator: 36, rate: 0 });
    expect(r.summary.history.latencyMs.samples).toBe(180);
    expect(r.paired.historyVsM2.episodes).toBe(36);
  } finally {
    vi.useRealTimers();
  }
});
