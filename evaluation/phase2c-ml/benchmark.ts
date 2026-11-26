import { createHash } from 'node:crypto';
import { analyze } from '../../src/engine';
import { corpus, features, seeds, type Episode } from './corpus';
import { fit, training, type Score } from './models';

export const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
type Scored = { episode: Episode; scores: number[] };

function ratio(n: number, d: number) { return d ? n / d : null; }

export function measure(data: Scored[], threshold: number) {
  let tp = 0, fp = 0, tn = 0, fn = 0, recoveryFrames = 0, recoveryAlerts = 0;
  let incidents = 0, detected = 0, delay = 0, normalEpisodes = 0, alertedNormalEpisodes = 0;
  for (const { episode: { active, recovery }, scores } of data) {
    const alarms = scores.map(score => score >= threshold);
    active.forEach((label, t) => {
      if (label) { if (alarms[t]) tp++; else fn++; }
      else { if (alarms[t]) fp++; else tn++; }
      if (recovery[t]) { recoveryFrames++; if (alarms[t]) recoveryAlerts++; }
    });
    const onset = active.indexOf(true);
    if (onset < 0) {
      normalEpisodes++;
      if (alarms.some(Boolean)) alertedNormalEpisodes++;
    } else {
      incidents++;
      const hit = alarms.findIndex((alarm, t) => alarm && active[t]);
      if (hit >= 0) { detected++; delay += hit - onset; }
    }
  }
  return { tp, fp, tn, fn, f1: ratio(2 * tp, 2 * tp + fp + fn), precision: ratio(tp, tp + fp), recall: ratio(tp, tp + fn),
    falsePositiveRate: ratio(fp, fp + tn), recoveryFrames, recoveryAlerts, recoveryFalsePositiveRate: ratio(recoveryAlerts, recoveryFrames),
    incidents, detected, meanDetectionDelayFrames: ratio(delay, detected), normalEpisodes, alertedNormalEpisodes };
}

export function calibrate(data: Scored[]) {
  const scores = data.flatMap(({ scores }) => scores);
  const neverAlert = Math.max(...scores) + 1;
  // Optimize validation frame F1 only; break ties in favor of higher thresholds.
  const candidates = [neverAlert, ...new Set(scores)].sort((a, b) => b - a);
  let threshold = neverAlert, best = -1;
  for (const candidate of candidates) {
    const f1 = measure(data, candidate).f1 ?? 0;
    if (f1 > best) { best = f1; threshold = candidate; }
  }
  return threshold;
}

const score = (episodes: Episode[], model: Score): Scored[] => episodes.map(episode => ({
  episode, scores: episode.samples.map((_, t) => model(features(episode.samples, t))),
}));
const rules = (episodes: Episode[]): Scored[] => episodes.map(episode => ({
  episode, scores: episode.samples.map(sample => Number(analyze([sample]).severity !== 'healthy')),
}));

export function benchmark() {
  const train = corpus('train');
  const validation = corpus('validation');
  const models = fit(train.flatMap(({ samples, active, recovery }) => samples.map((_, t) => ({
    x: features(samples, t), active: active[t],
    clean: [t, t - 1, t - 2].every(i => !active[Math.max(0, i)] && !recovery[Math.max(0, i)]),
  }))));
  const val = { rules: rules(validation), lr: score(validation, models.lr), ae: score(validation, models.ae) };
  const thresholds = { rules: 1, lr: calibrate(val.lr), ae: calibrate(val.ae) };
  // Final telemetry and labels are constructed only after model and threshold selection.
  const final = corpus('final');
  const test = { rules: rules(final), lr: score(final, models.lr), ae: score(final, models.ae) };
  const seen = new Set(train.map(e => e.family));
  const families = [...new Set(final.map(e => e.family))];
  const describe = (episodes: Episode[]) => ({ episodes: episodes.length, frames: episodes.flatMap(e => e.samples).length, sha256: digest(episodes) });
  return {
    protocol: 'phase2c-ml-v1', synthetic: true, seeds, training,
    splits: { train: describe(train), validation: describe(validation), final: describe(final) },
    arms: (['rules', 'lr', 'ae'] as const).map(arm => {
      const threshold = thresholds[arm];
      return { arm, threshold, validation: measure(val[arm], threshold), final: measure(test[arm], threshold),
        seen: measure(test[arm].filter(x => seen.has(x.episode.family)), threshold),
        unseen: measure(test[arm].filter(x => !seen.has(x.episode.family)), threshold),
        byFamily: Object.fromEntries(families.map(f => [f, measure(test[arm].filter(x => x.episode.family === f), threshold)])),
        finalScoreSha256: digest(test[arm].map(({ episode, scores }) => [episode.id, scores])),
      };
    }),
  };
}
