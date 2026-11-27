// Offline detector experiment. The final split is from the Phase 4B detector corpus only.
import { digest, measure, windowRules } from './benchmark';
import { corpus, features, type Episode } from './corpus';
import { fit, type Score } from './models';

const farLimit = 0.016;
const recallGoal = 0.9;
const frames = (episodes: Episode[]) => episodes.flatMap(episode => episode.samples.map((_, t) => ({
  x: features(episode.samples, t), active: episode.active[t], recovery: episode.recovery[t],
  clean: [t, t - 1, t - 2].every(i => !episode.active[Math.max(0, i)] && !episode.recovery[Math.max(0, i)]),
})));

function recoveryClassifier(rows: ReturnType<typeof frames>): Score {
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const center = rows[0].x.map((_, j) => mean(rows.map(r => r.x[j])));
  const sd = center.map((m, j) => Math.sqrt(mean(rows.map(r => (r.x[j] - m) ** 2))) || 1);
  const scale = (x: number[]) => [1, ...x.map((v, j) => (v - center[j]) / sd[j])];
  const inputs = rows.map(r => scale(r.x));
  const labels = rows.map(r => r.active ? 1 : r.recovery ? 2 : 0);
  const weights = Array.from({ length: 3 }, () => inputs[0].map(() => 0));
  const probabilities = (x: number[]) => {
    const logits = weights.map(w => w.reduce((s, v, j) => s + v * x[j], 0));
    const exp = logits.map(v => Math.exp(v - Math.max(...logits)));
    const total = exp.reduce((a, b) => a + b, 0);
    return exp.map(v => v / total);
  };
  for (let step = 0; step < 350; step++) {
    const grad = weights.map(w => w.map(() => 0));
    inputs.forEach((x, i) => probabilities(x).forEach((p, k) => {
      const residual = p - Number(labels[i] === k);
      x.forEach((v, j) => { grad[k][j] += residual * v; });
    }));
    weights.forEach((w, k) => w.forEach((v, j) => {
      w[j] -= 0.1 * (grad[k][j] / rows.length + (j ? 0.01 * v : 0));
    }));
  }
  return x => probabilities(scale(x))[1];
}

// Empirical negative-score percentile, not a calibrated incident probability.
function negativeRank(model: Score, negative: number[][]): Score {
  const scores = negative.map(model).sort((a, b) => a - b);
  return x => {
    const value = model(x);
    let lo = 0, hi = scores.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (scores[mid] <= value) lo = mid + 1; else hi = mid;
    }
    return lo / scores.length;
  };
}

const score = (episodes: Episode[], model: Score) => episodes.map(episode => ({
  episode, scores: episode.samples.map((_, t) => model(features(episode.samples, t))),
}));

function atFarBudget(data: ReturnType<typeof score>) {
  const negatives = data.flatMap(({ episode, scores }) => scores.filter((_, t) => !episode.active[t])).sort((a, b) => b - a);
  const all = data.flatMap(({ scores }) => scores);
  const boundary = negatives[Math.floor(farLimit * negatives.length)];
  // Inclusive alarms must exclude the entire tie group at the first disallowed negative.
  const allowed = all.filter(v => v > boundary);
  return allowed.length ? Math.min(...allowed) : Math.max(...all) + 1;
}

const train = corpus('train');
const calibration = corpus('calibration');
const rows = frames(train);
const baseline = fit(rows);
const recovery = recoveryClassifier(rows);
const negatives = frames(calibration).filter(r => !r.active).map(r => r.x);
const mlRank = negativeRank(recovery, negatives);
const dlRank = negativeRank(baseline.ae, negatives);
const ensemble: Score = x => (mlRank(x) + dlRank(x)) / 2;
const selected = Object.entries({ windowRules, ...baseline, recovery, ensemble }).map(([arm, model]) => {
  const data = score(calibration, model);
  const threshold = atFarBudget(data);
  return { arm, model, threshold, calibration: measure(data, threshold) };
});

const final = corpus('holdout');
const seen = new Set([...train, ...calibration].map(e => e.family));
const unseen = final.filter(e => !seen.has(e.family));
const families = [...new Set(unseen.map(e => e.family))];
const results = selected.map(({ model, threshold, ...arm }) => {
  const data = score(final, model);
  const overall = measure(data, threshold);
  const novel = measure(data.filter(({ episode }) => !seen.has(episode.family)), threshold);
  const qualifies = (m: typeof overall) => m.recall !== null && m.recall >= recallGoal &&
    m.falsePositiveRate !== null && m.falsePositiveRate <= farLimit;
  return { ...arm, threshold, final: overall, unseen: novel, qualifies: qualifies(overall) && qualifies(novel),
    unseenFamilies: Object.fromEntries(families.map(f => [f, measure(data.filter(d => d.episode.family === f), threshold)])) };
});
const report = { protocol: 'phase4e-detector-v1', synthetic: true, inputFrames: 3, farLimit, recallGoal, families,
  splits: [train, calibration, final].map(split => ({ episodes: split.length, sha256: digest(split) })), results };
process.stdout.write(`${JSON.stringify({ ...report, reportSha256: digest(report) }, null, 2)}\n`);
