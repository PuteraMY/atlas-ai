import { expect, test } from 'vitest';
import { calibrate, measure } from './benchmark';
import { corpus, features } from './corpus';

test('episode splits are disjoint and final-only families never appear in development', () => {
  const train = corpus('train'), validation = corpus('validation'), final = corpus('final');
  const episodes = [...train, ...validation, ...final];
  expect(new Set(episodes.map(e => JSON.stringify(e.samples))).size).toBe(episodes.length);
  const known = new Set([...train, ...validation].map(e => e.family));
  expect([...new Set(final.filter(e => !known.has(e.family)).map(e => e.family))]).toEqual(['traffic-collapse', 'oscillating', 'benign-shift']);
  for (const { active, recovery } of episodes) expect(recovery.every((label, i) => !label || !active[i])).toBe(true);
});

test('features depend only on current and prior telemetry', () => {
  const { samples } = corpus('train')[0];
  expect(features(samples, 3)).toEqual(features(samples.slice(0, 4), 3));
  expect(features(samples, 0)).toEqual(Array.from({ length: 3 }, () => features(samples, 0).slice(0, 4)).flat());
});

test('a recovery-only alert counts as a false positive, not a detection', () => {
  const episode = corpus('final').find(e => e.family === 'transient')!;
  const data = [{ episode, scores: episode.recovery.map(Number) }];
  expect(measure(data, 1)).toMatchObject({ detected: 0, incidents: 1, recoveryAlerts: 3, tp: 0, fp: 3, meanDetectionDelayFrames: null });
  expect(calibrate(data)).toBe(0);
});

test('calibration picks the highest threshold when validation F1 ties', () => {
  const episode = corpus('validation')[0];
  expect(calibrate([{ episode, scores: episode.active.map(() => 1) }])).toBe(2);
});
