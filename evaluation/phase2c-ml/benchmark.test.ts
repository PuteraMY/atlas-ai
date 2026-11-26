import { expect, test } from 'vitest';
import { benchmark, calibrate, measure, pairedComparison, windowRules } from './benchmark';
import { corpus, features } from './corpus';

test('episode splits are disjoint and final-only families never appear in development', () => {
  const train = corpus('train'), calibration = corpus('calibration'), holdout = corpus('holdout');
  const episodes = [...train, ...calibration, ...holdout];
  expect(new Set(episodes.map(e => e.id)).size).toBe(episodes.length);
  expect(new Set(episodes.map(e => JSON.stringify(e.samples))).size).toBe(episodes.length);
  const known = new Set([...train, ...calibration].map(e => e.family));
  expect([...new Set(holdout.filter(e => !known.has(e.family)).map(e => e.family))]).toEqual(['traffic-collapse', 'oscillating', 'benign-shift']);
  for (const { active, recovery } of episodes) expect(recovery.every((label, i) => !label || !active[i])).toBe(true);
});

test('features depend only on current and prior telemetry', () => {
  const { samples } = corpus('train')[0];
  expect(features(samples, 3)).toEqual(features(samples.slice(0, 4), 3));
  expect(features(samples, 0)).toEqual(Array.from({ length: 3 }, () => features(samples, 0).slice(0, 4)).flat());
});

test('a recovery-only alert counts as a false positive, not a detection', () => {
  const episode = corpus('holdout').find(e => e.family === 'transient')!;
  const data = [{ episode, scores: episode.recovery.map(Number) }];
  expect(measure(data, 1)).toMatchObject({ detected: 0, incidents: 1, recoveryAlerts: 3, tp: 0, fp: 3, meanDetectionDelayFrames: null });
  expect(calibrate(data)).toBe(0);
});

test('calibration picks the highest threshold when validation F1 ties', () => {
  const episode = corpus('calibration')[0];
  expect(calibrate([{ episode, scores: episode.active.map(() => 1) }])).toBe(2);
});

test('matched rules score prior samples as well as the current sample', () => {
  expect(windowRules([0, 0, 0, 0, 450, 0, 0, 0, 0, 0, 0, 0])).toBe(1);
});

test('paired counts separate incident detections from normal alerts and reject misalignment', () => {
  const [normal, incident] = ['healthy', 'transient'].map(f => corpus('holdout').find(e => e.family === f)!);
  const candidate = [{ episode: normal, scores: normal.active.map(() => 1) }, { episode: incident, scores: incident.active.map(Number) }];
  const baseline = [{ episode: normal, scores: normal.active.map(Number) }, { episode: incident, scores: incident.recovery.map(Number) }];
  expect(pairedComparison(candidate, 1, baseline, 1)).toMatchObject({
    incidentDetection: { candidateOnly: 1, baselineOnly: 0 },
    normalEpisodeAlert: { candidateOnly: 1, baselineOnly: 0 },
    recoveryFalsePositiveRateDelta: -1,
  });
  expect(() => pairedComparison(candidate, 1, [...baseline].reverse(), 1)).toThrow('aligned frames');
});

test('holdout labels cannot influence calibration or raw scores', () => {
  const original = benchmark();
  const relabeled = benchmark(split => corpus(split).map(episode => split === 'holdout'
    ? { ...episode, active: episode.active.map(() => false), recovery: episode.recovery.map(() => false) }
    : episode));
  expect(original.arms.filter(a => a.inputFrames === 3).map(a => a.arm)).toEqual(['windowRules', 'zMax', 'changeAware', 'lr', 'ae']);
  for (const [i, arm] of original.arms.entries()) {
    const other = relabeled.arms[i];
    expect(other.threshold).toBe(arm.threshold);
    expect(other.calibration).toEqual(arm.calibration);
    expect(other.holdoutScoreSha256).toBe(arm.holdoutScoreSha256);
    expect(other.holdout.incidents).toBe(0);
    const { tp, fp, tn, fn } = arm.holdout;
    expect(tp + fp + tn + fn).toBe(original.splits.holdout.frames);
  }
});
