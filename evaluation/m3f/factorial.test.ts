import { expect, it, vi } from 'vitest';
import { ruleDiagnosis } from '../../src/diagnostics';
import { generateTelemetry, scenarios, type Signal } from '../../src/engine';
import { loadCorpus as m3d } from '../m3d/corpus';
import { readEpisodes as m3e } from '../m3e/corpus';
import { assessHistory, assessWindow } from '../m3e/assessment';
import { buildHistory } from '../m3e/history';
import { assessArm, audit, validProjection } from './assessment';
import { evaluateFactorial } from './benchmark';
import { readCorpus } from './corpus';
import { effects } from './effects';
import { armIds, arms, choose, project } from './policy';

const corpus = readCorpus();

it('keeps fresh episodes, randomized cluster clocks and eight reversed-onset pairs', () => {
  const fingerprint = (s: Signal[]) => JSON.stringify(s.map(v => [v.time, v.latency, v.errors, v.cpu]));
  const previous = [...m3d(), ...m3e()].map(e => fingerprint(e.samples));
  previous.push(...scenarios.map(s => fingerprint(generateTelemetry(s))));
  expect(new Set(corpus.map(e => fingerprint(e.samples))).size).toBe(48);
  const clusters = new Set(corpus.map(e => e.cluster));
  expect(clusters.size).toBe(40);
  const clocks = new Set<string>();
  for (const cluster of clusters) {
    const group = corpus.filter(e => e.cluster === cluster);
    clocks.add(group[0].samples[0].time);
    expect(group).toHaveLength(group[0].stratum === 'multi' ? 2 : 1);
    if (group.length === 2) {
      expect(group[0].primary).not.toBe(group[1].primary);
      expect(group[0].samples.at(-1)).toEqual(group[1].samples.at(-1));
    }
  }
  expect(clocks.size).toBe(40);
  for (const e of corpus) {
    expect(e.id).toMatch(/^[a-f0-9]{16}$/);
    expect(previous).not.toContain(fingerprint(e.samples));
    expect(e.samples).toHaveLength(4);
  }
});

it('limits the actual adapter and validator to their assigned projection', async () => {
  const { samples } = corpus.find(e => e.stratum === 'multi')!;
  for (const arm of armIds) {
    const window = project(samples, arm);
    const expected = buildHistory(window);
    expect(validProjection(window, Object.assign({}, expected, { cluster: 'hidden' }))).toBe(false);
    const adapter = vi.fn(async (view: typeof expected) => {
      expect(view).toEqual(expected);
      return choose(view, arms[arm].abstain);
    });
    const original = await assessArm(samples, arm, adapter);
    expect(original.mode).toBe('history');
    expect(adapter).toHaveBeenCalledTimes(1);
    if (arms[arm].frames === 1) {
      const hidden = samples.map((s, i) => i === 3 ? s : { ...s, time: 'unavailable', cpu: NaN });
      expect(await assessArm(hidden, arm)).toEqual(original);
      const invalid = await assessArm(samples, arm, async () => choose(buildHistory(samples), true));
      expect(invalid).toEqual({ mode: 'fallback', reason: 'invalid-output', baseline: ruleDiagnosis(samples) });
    }
  }
});

it('preserves M2 intent in A and the M3E decision in D for all nominal windows', async () => {
  const intents: Record<string, string> = {
    'Continue monitoring. Thresholds are illustrative, not production SLOs.': 'monitor',
    'Inspect application logs and dependency health; validate before rollback.': 'inspect-errors',
    'Check workload changes, resource limits and recent deployments.': 'inspect-workload',
    'Compare request traces and service dependency timings.': 'compare-traces',
  };
  for (const { samples } of corpus) {
    const a = await assessArm(samples, 'A');
    expect(a.mode).toBe('history');
    if (a.mode === 'history') {
      const selected = a.decision.kind === 'investigate' ? a.decision.check : a.decision.kind;
      expect(selected).toBe(intents[ruleDiagnosis(samples).diagnosis.nextStep]);
    }
    expect(await assessArm(samples, 'D')).toEqual(await assessHistory(samples));
  }
});

it('distinguishes reversed CPU/latency onsets, ties, missing observations and recovery', () => {
  const sample = (time: string, cpu: number, latency: number): Signal => ({ time, cpu, latency, errors: 1, requests: 400 });
  const timeline = [sample('07:40', 76, 290), sample('07:45', 85, 290), sample('07:50', 88, 450), sample('07:55', 89, 490)];
  const decisions = () => armIds.map(a => {
    const d = choose(buildHistory(project(timeline, a)), arms[a].abstain);
    return d.kind === 'investigate' ? d.check : d.kind === 'abstain' ? d.reason : d.kind;
  });
  expect(decisions()).toEqual(['inspect-workload', 'inspect-workload', 'ambiguous', 'inspect-workload']);
  timeline[1] = sample('07:45', 70, 470);
  expect(decisions()).toEqual(['inspect-workload', 'compare-traces', 'ambiguous', 'compare-traces']);
  timeline[1] = sample('07:45', 85, 470);
  expect(decisions()).toEqual(['inspect-workload', 'inspect-workload', 'ambiguous', 'ambiguous']);
  timeline[1].latency = NaN;
  expect(decisions()).toEqual(['inspect-workload', 'inspect-workload', 'ambiguous', 'insufficient']);
  const d = choose(buildHistory(timeline), true);
  expect(audit(timeline, false, d).grounded).toBe(false);
  expect(audit(timeline, true, { ...d, evidenceIds: [...d.evidenceIds].reverse() }).grounded).toBe(true);
  expect(audit(timeline, true, { ...d, evidenceIds: d.evidenceIds.map(() => d.evidenceIds[0]) }).citationsValid).toBe(false);
  expect(audit(timeline, true, { ...d, extra: true }).grounded).toBe(false);
  timeline[3] = sample('07:55', 72, 255);
  expect(decisions()).toEqual(['monitor', 'monitor', 'monitor', 'monitor']);
});

it('includes synchronous validation in the deadline budget', async () => {
  vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] });
  try {
    const samples = corpus[0].samples;
    const response = await assessWindow(samples, async view => choose(view, true), () => {
      vi.advanceTimersByTime(2001);
      return true;
    });
    expect(response).toEqual({ mode: 'fallback', reason: 'timeout', baseline: ruleDiagnosis(samples) });
  } finally {
    vi.useRealTimers();
  }
});

it('forms fractional main effects and the interaction before resampling the matched cluster', () => {
  const row = { stratum: 'test', cluster: 'pair' };
  const result = effects([
    { ...row, outcomes: { A: 1, B: 1, C: 0, D: 1 } },
    { ...row, outcomes: { A: 0, B: 1, C: 0, D: 1 } },
  ]);
  expect(result.historyMain).toMatchObject({ deltaPp: 75, interval95Pp: [75, 75] });
  expect(result.abstentionMain.deltaPp).toBe(-25);
  expect(result.interaction).toMatchObject({ deltaPp: 50, interval95Pp: [50, 50] });
  expect(result.combined.deltaPp).toBe(result.historyMain.deltaPp + result.abstentionMain.deltaPp);
  expect(effects([{ ...row, outcomes: { A: 0, B: 1, C: 0, D: 1 } }]).interaction.interval95Pp).toEqual([0, 0]);
});

it('counts every delivered decision and all 388 separate fault probes', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
  try {
    const pending = evaluateFactorial();
    await vi.runAllTimersAsync();
    const r = await pending;
    expect(r.rows).toHaveLength(48);
    expect(r.invariantCells).toBe(192);
    expect(r.probes).toHaveLength(388);
    expect(r.probes.filter(p => p.reason === 'timeout').map(p => [p.arm, p.elapsedMs, p.cancelled]))
      .toEqual(armIds.map(arm => [arm, 2000, true]));
    expect(r.engineeringPassed).toBe(true);
    expect(r.summary.A.abstention.precision.rate).toBe(null);
    expect(r.summary.C.abstention).toMatchObject({ tp: 12, fp: 16, fn: 4, validInsufficient: 0 });
    expect(r.summary.D.abstention).toMatchObject({ tp: 16, fp: 0, fn: 0, validInsufficient: 8 });
    expect(r.contrasts.interaction.interval95Pp[0]).toBeGreaterThan(0);
  } finally {
    vi.useRealTimers();
  }
});
