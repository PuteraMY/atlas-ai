import { describe, expect, it, vi } from 'vitest';
import { ruleDiagnosis } from '../../src/diagnostics';
import { type Signal, generateTelemetry, scenarios } from '../../src/engine';
import { loadCorpus as m3d, type Intent } from '../m3d/corpus';
import { clusterMean } from '../m3d/paired';
import { readEpisodes as m3e } from '../m3e/corpus';
import { readCorpus as m3f } from '../m3f/corpus';
import { dispatch, evaluateDelivery, studyArms } from './assess';
import { evaluateDecisionCost } from './benchmark';
import { readStressCorpus } from './corpus';
import { classify, costs, deliveredIntent, type Outcome } from './loss';

const episodes = readStressCorpus();

describe('preregistered decision loss', () => {
  const intents: Intent[] = ['monitor', 'abstain', 'latency', 'errors', 'cpu'];
  const matrix: Outcome[][] = [
    ['correct', 'deferredMonitoring', 'falseAlarm', 'falseAlarm', 'falseAlarm'],
    ['falseReassurance', 'correct', 'unsafeInvestigation', 'unsafeInvestigation', 'unsafeInvestigation'],
    ['missedInvestigation', 'deferredInvestigation', 'correct', 'wrongPriority', 'wrongPriority'],
    ['missedInvestigation', 'deferredInvestigation', 'wrongPriority', 'correct', 'wrongPriority'],
    ['missedInvestigation', 'deferredInvestigation', 'wrongPriority', 'wrongPriority', 'correct'],
  ];
  it('partitions all 25 intent pairs and applies the three frozen cost profiles', () => {
    for (const [i, expected] of intents.entries()) {
      expect(intents.map(got => classify(expected, got))).toEqual(matrix[i]);
    }
    expect(Object.entries(costs).map(([name, c]) => [name, c.primary, c.caution, c.delay])).toEqual([
      ['correct', 0, 0, 0], ['wrongPriority', 4, 5, 3], ['missedInvestigation', 6, 7, 10],
      ['deferredInvestigation', 2, 1, 8], ['falseAlarm', 2, 4, 1], ['deferredMonitoring', 1, 1, 3],
      ['unsafeInvestigation', 8, 16, 4], ['falseReassurance', 5, 10, 3],
    ]);
    expect(() => deliveredIntent('other')).toThrow();
  });

  it('keeps cluster members paired and returns loss units without percentage scaling', () => {
    const e = { stratum: 'regular', cluster: 'pair' };
    expect(clusterMean([{ ...e, delta: -8 }, { ...e, delta: 2 }])).toEqual({ episodes: 2, mean: -3, interval95: [-3, -3] });
  });
});

it('keeps all eight strata, the four reversed pairs and new observations', () => {
  const fingerprint = (s: Signal[]) => JSON.stringify(s.map(v => [v.time, v.latency, v.errors, v.cpu]));
  const prior = new Set([...m3d(), ...m3e(), ...m3f()].map(e => fingerprint(e.samples)));
  for (const scenario of scenarios) prior.add(fingerprint(generateTelemetry(scenario)));
  expect(episodes).toHaveLength(64);
  expect(episodes.every(e => !prior.has(fingerprint(e.samples)))).toBe(true);
  const strata = new Set(episodes.map(e => e.stratum));
  expect(strata.size).toBe(8);
  for (const stratum of strata) expect(episodes.filter(e => e.stratum === stratum)).toHaveLength(8);
  const clusters = new Set(episodes.map(e => e.cluster));
  expect(clusters.size).toBe(60);
  for (const cluster of clusters) {
    const members = episodes.filter(e => e.cluster === cluster);
    expect(members).toHaveLength(members[0].stratum === 'regular' ? 2 : 1);
    if (members.length === 2) {
      expect(members[0].primary).not.toBe(members[1].primary);
      expect(members[0].samples.at(-1)).toEqual(members[1].samples.at(-1));
    }
  }
});

it('separates safe fallback on incomplete values from an explicit decision', async () => {
  const episode = episodes.find(e => e.stratum === 'partial-end')!;
  const d = await dispatch(episode.samples, 'D');
  expect(d).toEqual({ mode: 'fallback', reason: 'provider-error', baseline: ruleDiagnosis(episode.samples) });
  const scored = evaluateDelivery(episode, 'D', d);
  expect(scored).toMatchObject({ delivered: 'abstain', path: 'fallback', reason: 'insufficient', fallbackExact: true,
    baselineReason: 'missing-data', freshness: 'no-citations', grounded: true, outcome: 'correct' });
  if ('mode' in d && d.mode === 'fallback') {
    const { evidence, diagnosis, fallbackReason } = d.baseline;
    const reordered = { ...d, baseline: { diagnosis, fallbackReason, evidence } };
    expect(evaluateDelivery(episode, 'D', reordered).fallbackExact).toBe(false);
  }
  const baseline = evaluateDelivery(episode, 'M2', await dispatch(episode.samples, 'M2'));
  expect(baseline).toMatchObject({ delivered: 'abstain', path: 'direct', fallbackExact: null });
});

it('distinguishes visible support from a current finding without passing schedule or gold to policies', async () => {
  const episode = episodes.find(e => e.stratum === 'absent-end')!;
  for (const arm of studyArms) {
    const response = await dispatch(episode.samples, arm);
    const stale = evaluateDelivery(episode, arm, response);
    const observed = evaluateDelivery({ ...episode, expectedAt: episode.samples.at(-1)!.time, id: 'new-id' }, arm, response);
    expect(stale).toMatchObject({ freshness: 'earlier-only', citationsValid: true, grounded: true });
    expect(observed.freshness).toBe('includes-expected-end');
    expect(observed.delivered).toBe(stale.delivered);
  }
});

it('reports an engineering pass independently of the failed safety and recall gates', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
  try {
    const pending = evaluateDecisionCost();
    await vi.runAllTimersAsync();
    const study = await pending;
    expect(study.probes).toHaveLength(516);
    expect(study.probes.filter(p => p.reason === 'timeout').map(p => [p.arm, p.elapsedMs, p.cancelled]))
      .toEqual(['A', 'B', 'C', 'D'].map(a => [a, 2000, true]));
    expect(study.engineeringPassed).toBe(true);
    expect(study.researchPassed).toBe(false);
    expect(study.researchCriteria).toEqual({ lowerPrimaryLoss: true, safePartialEnd: true, safeAbsentEnd: false, actionableRecall: false });
    expect(study.summary.D.partialEnd).toMatchObject({ episodes: 8, abstain: 8, explicitAbstentions: 0, fallbacks: 8 });
    expect(study.summary.D.absentEnd).toMatchObject({ concrete: 6, monitor: 2, abstain: 0 });
    expect(study.summary.D.abstention).toMatchObject({ tp: 32, fp: 8, fn: 8, explicit: 32, viaFallback: 8 });
    expect(study.summary.D.loss.primary).toEqual({ total: 74, mean: 74 / 64 });
    expect(study.summary.M2.loss.primary.total).toBe(282);
    expect(study.paired.lossDifferences).toHaveLength(12);
    expect(study.rows.filter(r => r.stratum === 'near').every(r =>
      r.cells.D.delivered === 'abstain' && r.cells.D.reason === 'insufficient' && r.reason === 'ambiguous')).toBe(true);
  } finally {
    vi.useRealTimers();
  }
});
