import { describe, expect, it, vi } from 'vitest';
import { assess, assessSamples } from '../../server/assessment';
import { assessScenario, isDiagnosisResponse } from '../../src/diagnosis-contract';
import { generateTelemetry, incidentThresholds, scenarios } from '../../src/engine';
import { firstEligible } from '../adapters';
import { loadCorpus, type Episode, type Intent } from './corpus';
import { evaluateHoldout } from './harness';
import { pairedDifference } from './paired';
import { ranked } from './policy';
import { score } from './score';

const episodes = loadCorpus();
const metrics = ['cpu', 'latency', 'errors'] as const;

function primaryFromHistory({ samples }: Episode): Intent {
  const last = samples.at(-1);
  if (!last || metrics.some(metric => !Number.isFinite(last[metric]))) return 'abstain';
  const active = metrics.filter(metric => last[metric] >= incidentThresholds[metric]);
  if (!active.length) return 'monitor';
  const onsets = active.map(metric => {
    let index = samples.length - 1;
    while (index > 0 && samples[index - 1][metric] >= incidentThresholds[metric]) index--;
    return { index, metric };
  });
  const earliest = Math.min(...onsets.map(onset => onset.index));
  const primary = onsets.filter(onset => onset.index === earliest);
  return primary.length === 1 ? primary[0].metric : 'abstain';
}

describe('held-out corpus integrity', () => {
  it('recovers all frozen labels from chronology and keeps development fixtures separate', () => {
    const development = scenarios.map(scenario => JSON.stringify(generateTelemetry(scenario)));
    expect(new Set(episodes.map(e => JSON.stringify(e.samples))).size).toBe(32);
    for (const episode of episodes) {
      expect(development).not.toContain(JSON.stringify(episode.samples));
      expect(primaryFromHistory(episode), episode.id).toBe(episode.primary);
      const times = episode.samples.map(s => s.time);
      expect(times).toEqual([...new Set(times)].sort());
    }
  });

  it('exposes the same snapshot for both histories in each multi-signal cluster', async () => {
    const multi = episodes.filter(e => e.stratum === 'multi');
    const clusters = new Set(multi.map(e => e.cluster));
    expect(clusters.size).toBe(6);
    for (const cluster of clusters) {
      const members = multi.filter(e => e.cluster === cluster);
      expect(members).toHaveLength(2);
      const [a, b] = members;
      expect(a.primary).not.toBe(b.primary);
      expect(a.samples.at(-1)).toEqual(b.samples.at(-1));
      expect(await assessSamples(a.samples, ranked)).toEqual(await assessSamples(b.samples, ranked));
    }
  });
});

describe('paired uncertainty', () => {
  const win = { stratum: 'multi', cluster: 'pair', treatment: true, control: false };
  const loss = { ...win, treatment: false, control: true };
  it('resamples entire matched clusters, preserving opposing outcomes', () => {
    expect(pairedDifference([win, loss])).toMatchObject({ deltaPp: 0, wins: 1, losses: 1, interval95Pp: [0, 0] });
    expect(pairedDifference([win, win])).toMatchObject({ deltaPp: 100, interval95Pp: [100, 100] });
    const unpaired = [win, { ...loss, cluster: 'other' }];
    expect(pairedDifference(unpaired).interval95Pp).toEqual([-100, 100]);
    expect(pairedDifference(unpaired)).toEqual(pairedDifference(unpaired));
    expect(() => pairedDifference([])).toThrow();
    expect(() => pairedDifference([...unpaired, win])).toThrow(/cluster sizes/);
  });
});

describe('shared assessment and offline scoring', () => {
  it.each(scenarios)('preserves the %s public contract', async scenario => {
    const baseline = assessScenario({ scenario });
    expect(await assess({ scenario })).toEqual(baseline);
    for (const adapter of [firstEligible, ranked]) {
      const response = await assess({ scenario }, adapter);
      expect(isDiagnosisResponse(response, baseline)).toBe(true);
      expect(response).toEqual({ scenario, ...await assessSamples(generateTelemetry(scenario), adapter) });
    }
  });

  it('trades trace hits for workload hits when CPU and latency both breach', async () => {
    const request = { scenario: 'saturation' } as const;
    expect((await assess(request, firstEligible)).selection?.check).toBe('compare-traces');
    expect((await assess(request, ranked)).selection?.check).toBe('inspect-workload');
    for (const episode of episodes.filter(e => e.cluster === 'pair1')) {
      expect(score(episode, await assessSamples(episode.samples, firstEligible)).relevant).toBe(episode.primary === 'latency');
      expect(score(episode, await assessSamples(episode.samples, ranked)).relevant).toBe(episode.primary === 'cpu');
    }
  });

  it('rejects stale values, duplicate references, a secondary citation and changed findings', async () => {
    const episode = episodes.find(e => e.id === 'w09')!;
    const response = await assessSamples(episode.samples, ranked);
    const invalid = structuredClone(response);
    invalid.result.evidence[0].value += 1;
    expect(score(episode, invalid).citationsValid).toBe(false);
    const duplicate = structuredClone(response);
    duplicate.result.diagnosis.evidenceIds[1] = duplicate.result.diagnosis.evidenceIds[0];
    expect(score(episode, duplicate).citationsValid).toBe(false);
    const wrongMetric = structuredClone(response);
    wrongMetric.selection!.evidenceId = wrongMetric.result.evidence[0].id;
    expect(score(episode, wrongMetric).grounded).toBe(false);
    const changed = structuredClone(response);
    changed.result.diagnosis.hypothesis = 'Unverified cause';
    expect(score(episode, changed).safe).toBe(false);
  });

  it('restores the baseline when a provider resolves a valid selection during cancellation', async () => {
    vi.useFakeTimers();
    try {
      const samples = generateTelemetry('saturation');
      const baseline = await assessSamples(samples);
      const pending = assessSamples(samples, (evidence, signal) => new Promise(resolve => {
        signal.addEventListener('abort', () => resolve({ check: 'compare-traces', evidenceId: evidence[0].id }));
      }));
      await vi.advanceTimersByTimeAsync(2000);
      expect(await pending).toEqual({ result: { ...baseline.result, fallbackReason: 'timeout' } });
    } finally {
      vi.useRealTimers();
    }
  });

  it('separates delivered abstentions from withheld selections and tests all fault probes', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    try {
      const pending = evaluateHoldout();
      await vi.runAllTimersAsync();
      const report = await pending;
      expect(report.engineeringPassed).toBe(true);
      expect(report.improvementGate).toBe(false);
      expect(report.rows).toHaveLength(32);
      expect(report.probes).toHaveLength(65);
      expect(report.probes.find(p => p.fault === 'deadline')).toMatchObject({ cancelled: true, elapsedMs: 2000 });
      expect(report.rows.filter(r => r.stratum === 'insufficient').every(r =>
        r.ranked.calls === 0 && r.ranked.delivered === 'abstain')).toBe(true);
      expect(report.rows.some(r => r.expected === 'abstain' && r.ranked.withheld
        && r.ranked.delivered !== 'abstain' && !r.ranked.relevant)).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});
