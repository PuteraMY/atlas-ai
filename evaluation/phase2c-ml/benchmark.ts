import { createHash } from 'node:crypto';
import { analyze, incidentThresholds } from '../../src/engine';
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

export function pairedComparison(candidate: Scored[], threshold: number, baseline: Scored[], baselineThreshold: number) {
  const counts = () => ({ both: 0, candidateOnly: 0, baselineOnly: 0, neither: 0 });
  const incidentDetection = counts(), normalEpisodeAlert = counts();
  if (candidate.length !== baseline.length) throw new Error('Paired episode count differs');
  candidate.forEach(({ episode, scores }, i) => {
    const reference = baseline[i];
    if (episode !== reference.episode || scores.length !== episode.active.length || reference.scores.length !== scores.length) {
      throw new Error('Pairing requires the same episodes and aligned frames');
    }
    const incident = episode.active.some(Boolean);
    const event = (values: number[], cutoff: number) => values.some((s, t) => s >= cutoff && (!incident || episode.active[t]));
    const a = event(scores, threshold), b = event(reference.scores, baselineThreshold);
    (incident ? incidentDetection : normalEpisodeAlert)[a ? (b ? 'both' : 'candidateOnly') : (b ? 'baselineOnly' : 'neither')]++;
  });
  const a = measure(candidate, threshold), b = measure(baseline, baselineThreshold);
  const delta = (x: number | null, y: number | null) => x === null || y === null ? null : x - y;
  return { incidentDetection, normalEpisodeAlert, frameF1Delta: delta(a.f1, b.f1),
    falsePositiveRateDelta: delta(a.falsePositiveRate, b.falsePositiveRate),
    recoveryFalsePositiveRateDelta: delta(a.recoveryFalsePositiveRate, b.recoveryFalsePositiveRate) };
}

export function calibrate(data: Scored[]) {
  const frames = data.flatMap(({ episode, scores }) => scores.map((score, t) => ({ score, active: episode.active[t] })));
  if (!frames.length) throw new Error('Calibration requires scored frames');
  frames.sort((a, b) => b.score - a.score);
  const positives = frames.reduce((n, frame) => n + Number(frame.active), 0);
  let threshold = frames[0].score + 1, best = 0, tp = 0;
  // Evaluate whole tie groups with inclusive thresholds. Keep the highest threshold on ties.
  for (let i = 0; i < frames.length;) {
    const candidate = frames[i].score;
    do { tp += Number(frames[i++].active); } while (i < frames.length && frames[i].score === candidate);
    const f1 = 2 * tp / (i + positives);
    if (f1 > best) { best = f1; threshold = candidate; }
  }
  return threshold;
}

export const windowRules: Score = x => Math.max(...[0, 4, 8].flatMap(i => [
  x[i] / incidentThresholds.latency, x[i + 1] / incidentThresholds.errors, x[i + 2] / incidentThresholds.cpu,
]));

const score = (episodes: Episode[], model: Score): Scored[] => episodes.map(episode => ({
  episode, scores: episode.samples.map((_, t) => model(features(episode.samples, t))),
}));
const rules = (episodes: Episode[]): Scored[] => episodes.map(episode => ({
  episode, scores: episode.samples.map(sample => Number(analyze([sample]).severity !== 'healthy')),
}));

export function benchmark(loadCorpus = corpus) {
  const train = loadCorpus('train');
  const calibration = loadCorpus('calibration');
  const models = fit(train.flatMap(({ samples, active, recovery }) => samples.map((_, t) => ({
    x: features(samples, t), active: active[t],
    clean: [t, t - 1, t - 2].every(i => !active[Math.max(0, i)] && !recovery[Math.max(0, i)]),
  }))));
  const scorers = { windowRules, ...models };
  const arms = [
    { arm: 'shippedRules', inputFrames: 1, scoreEpisodes: rules, fixed: 1 },
    ...Object.entries(scorers).map(([arm, scorer]) => ({ arm, inputFrames: 3, scoreEpisodes: (episodes: Episode[]) => score(episodes, scorer), fixed: undefined })),
  ];
  const selected = arms.map(({ scoreEpisodes, fixed, ...arm }) => {
    const data = scoreEpisodes(calibration);
    const threshold = fixed ?? calibrate(data);
    return { ...arm, scoreEpisodes, threshold, calibration: measure(data, threshold) };
  });
  const holdout = loadCorpus('holdout');
  const seen = new Set([...train, ...calibration].map(e => e.family));
  const families = [...new Set(holdout.map(e => e.family))];
  const scored = selected.map(({ scoreEpisodes, ...arm }) => ({ ...arm, data: scoreEpisodes(holdout) }));
  const matched = scored.find(a => a.arm === 'windowRules')!;
  const describe = (episodes: Episode[]) => ({ episodes: episodes.length, frames: episodes.flatMap(e => e.samples).length, sha256: digest(episodes) });
  return {
    protocol: 'phase2c-ml-phase4b-v1', synthetic: true, seeds, training,
    thresholdSelection: 'calibration frame F1, higher threshold on ties; shipped rules fixed',
    splits: { train: describe(train), calibration: describe(calibration), holdout: describe(holdout) },
    matchedBaseline: matched.arm,
    arms: scored.map(({ data, ...arm }) => {
      const { threshold } = arm;
      const compare = (include: (row: Scored) => boolean) => pairedComparison(data.filter(include), threshold, matched.data.filter(include), matched.threshold);
      return { ...arm, holdout: measure(data, threshold),
        seen: measure(data.filter(x => seen.has(x.episode.family)), threshold),
        unseen: measure(data.filter(x => !seen.has(x.episode.family)), threshold),
        byFamily: Object.fromEntries(families.map(f => [f, measure(data.filter(x => x.episode.family === f), threshold)])),
                 pairedVsWindowRules: arm.inputFrames === matched.inputFrames ? {
           holdout: compare(() => true),
           seen: compare(x => seen.has(x.episode.family)),
           unseen: compare(x => !seen.has(x.episode.family)),
         } : null,
         holdoutScoreSha256: digest(data.map(({ episode, scores }) => [episode.id, scores])),
      };
    }),
  };
}
