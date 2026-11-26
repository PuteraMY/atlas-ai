// Development-only synthetic experiment. Does not load any Phase 4B splits.
import { digest, measure, windowRules } from './benchmark';
import { features, random, type Episode } from './corpus';
import type { Score } from './models';

const farLimit = 0.016;
const recallGoal = 0.9;
const steps = 250;
const seeds = { fit: 80491, tune: 80497, check: 80513 } as const;
const familiar = ['quiet', 'delay', 'faults', 'saturation', 'demand-step'] as const;
const stress = ['throughput-drop', 'alternating-faults', 'benign-ramp'] as const;

function development(split: keyof typeof seeds, count: number): Episode[] {
  const rng = random(seeds[split]);
  const noise = (scale: number) => (rng() + rng() - 1) * scale;
  return (split === 'check' ? [...familiar, ...stress] : familiar).flatMap(family =>
    Array.from({ length: count }, (_, i) => {
      const onset = 8 + Math.floor(rng() * 8);
      const end = onset + 2 + Math.floor(rng() * 9);
      const gain = 0.4 + 0.9 * rng();
      const phase = rng() * 6;
      const base = [155 + noise(95), 1 + noise(1.2), 51 + noise(34), 900 + noise(350)];
      const incident = !['quiet', 'demand-step', 'benign-ramp'].includes(family);
      const active = Array.from({ length: 36 }, (_, t) => incident && t >= onset && t < end);
      const recovery = active.map((_, t) => incident && t >= end && t < end + 5);
      const samples = active.map((_, t) => {
        const load = Math.sin(t / 5 + phase) + noise(0.6);
        let latency = base[0] + 43 * load + noise(65);
        let errors = base[1] + noise(1.4);
        let cpu = base[2] + 12 * load + noise(14);
        let requests = base[3] + 125 * load + noise(150);
        const s = gain * (active[t] ? Math.min(1, 0.55 + (t - onset) / 5) : recovery[t] ? 0.09 * (end + 5 - t) : 0);
        if (family === 'delay') latency += 280 * s;
        if (family === 'faults') { errors += 5.5 * s; requests -= 170 * s; }
        if (family === 'saturation') { cpu += 42 * s; latency += 160 * s; }
        if (family === 'throughput-drop') requests -= 510 * s;
        if (family === 'alternating-faults') {
          if ((t - onset) % 2) latency += 230 * s;
          else { errors += 3.8 * s; requests -= 210 * s; }
        }
        if (t >= onset && (family === 'demand-step' || family === 'benign-ramp')) {
          const shift = gain * (family === 'demand-step' ? 1 : Math.min(1, (t - onset) / 7));
          requests += 300 * shift; latency += 85 * shift; cpu += 20 * shift;
        }
        return { time: `00:${String(t).padStart(2, '0')}`, latency: Math.max(0, latency),
          errors: Math.max(0, errors), cpu: Math.max(0, Math.min(100, cpu)), requests: Math.max(0, requests) };
      });
      return { id: `phase4e-dev/${split}/${family}/${i}`, family, active, recovery, samples };
    }));
}

type Extract = typeof features;
const multiscale: Extract = (samples, t) => {
  const short = features(samples, t);
  const x = [...short];
  for (const width of [3, 8]) {
    const history = samples.slice(Math.max(0, t - width), t);
    const means = [0, 0, 0, 0];
    for (const { latency, errors, cpu, requests } of history) {
      means[0] += latency; means[1] += errors; means[2] += cpu; means[3] += requests;
    }
    for (let j = 0; j < means.length; j++) {
      const mean = history.length ? means[j] / history.length : short[j];
      x.push(mean, short[j] - mean);
    }
  }
  return x;
};

function classifier(episodes: Episode[], extract: Extract, recoveryClass: boolean, balance: boolean): Score {
  const rows = episodes.flatMap(e => e.samples.map((_, t) => ({
    x: extract(e.samples, t), label: e.active[t] ? 1 : recoveryClass && e.recovery[t] ? 2 : 0,
  })));
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const center = rows[0].x.map((_, j) => mean(rows.map(r => r.x[j])));
  const sd = center.map((m, j) => Math.sqrt(mean(rows.map(r => (r.x[j] - m) ** 2))) || 1);
  const scale = (x: number[]) => [1, ...x.map((v, j) => (v - center[j]) / sd[j])];
  const classes = recoveryClass ? 3 : 2;
  const counts = Array.from({ length: classes }, (_, k) => rows.filter(r => r.label === k).length);
  const inputs = rows.map(({ x, label }) => ({ x: scale(x), label, weight: balance ? rows.length / (classes * counts[label]) : 1 }));
  const weights = Array.from({ length: classes }, () => inputs[0].x.map(() => 0));
  const probabilities = (x: number[]) => {
    const logits = weights.map(w => w.reduce((s, v, j) => s + v * x[j], 0));
    const max = Math.max(...logits);
    const exp = logits.map(v => Math.exp(v - max));
    const total = exp.reduce((a, b) => a + b, 0);
    return exp.map(v => v / total);
  };
  for (let step = 0; step < steps; step++) {
    const grad = weights.map(w => w.map(() => 0));
    for (const { x, label, weight } of inputs) probabilities(x).forEach((p, k) => {
      const residual = weight * (p - Number(label === k));
      x.forEach((v, j) => { grad[k][j] += residual * v; });
    });
    weights.forEach((w, k) => w.forEach((v, j) => {
      w[j] -= 0.1 * (grad[k][j] / rows.length + (j ? 0.01 * v : 0));
    }));
  }
  return x => probabilities(scale(x))[1];
}

const score = (episodes: Episode[], model: Score, extract: Extract) => episodes.map(episode => ({
  episode, scores: episode.samples.map((_, t) => model(extract(episode.samples, t))),
}));

function atFarBudget(data: ReturnType<typeof score>) {
  const negatives = data.flatMap(({ episode, scores }) => scores.filter((_, t) => !episode.active[t])).sort((a, b) => b - a);
  const all = data.flatMap(({ scores }) => scores);
  const boundary = negatives[Math.floor(farLimit * negatives.length)];
  // Inclusive alarms must exclude the entire tie group at the first disallowed negative.
  const allowed = all.filter(v => v > boundary);
  return allowed.length ? Math.min(...allowed) : Math.max(...all) + 1;
}

const train = development('fit', 40);
const calibration = development('tune', 20);
const arms = [
  { arm: 'windowRules', extract: features, model: windowRules },
  ...[
    { arm: 'shortBinary', extract: features, recoveryClass: false, balance: false },
    { arm: 'multiscaleBinary', extract: multiscale, recoveryClass: false, balance: false },
    { arm: 'multiscaleRecovery', extract: multiscale, recoveryClass: true, balance: false },
    { arm: 'multiscaleBalancedRecovery', extract: multiscale, recoveryClass: true, balance: true },
  ].map(({ arm, extract, recoveryClass, balance }) => ({ arm, extract, model: classifier(train, extract, recoveryClass, balance) })),
];
const selected = arms.map(({ model, extract, ...arm }) => {
  const data = score(calibration, model, extract);
  const threshold = atFarBudget(data);
  return { ...arm, model, extract, threshold, tune: measure(data, threshold) };
});

const check = development('check', 24);
const unseen = new Set<string>(stress);
const meetsTargets = (m: ReturnType<typeof measure>) => m.recall !== null && m.recall >= recallGoal &&
  m.falsePositiveRate !== null && m.falsePositiveRate <= farLimit;
const results = selected.map(({ model, extract, threshold, ...arm }) => {
  const data = score(check, model, extract);
  const overall = measure(data, threshold);
  const stressOnly = measure(data.filter(d => unseen.has(d.episode.family)), threshold);
  return { ...arm, threshold, inputFrames: extract === multiscale ? 9 : 3, overall, stressOnly,
    meetsDevelopmentTargets: meetsTargets(overall) && meetsTargets(stressOnly),
    byFamily: Object.fromEntries([...familiar, ...stress].map(f => [f, measure(data.filter(d => d.episode.family === f), threshold)])) };
});
const describe = (episodes: Episode[]) => ({ episodes: episodes.length, frames: episodes.reduce((n, e) => n + e.samples.length, 0), sha256: digest(episodes) });
const report = { protocol: 'phase4e-dev-v1', synthetic: true, deployment: 'offline-only', seeds, steps, farLimit, recallGoal,
  splits: { fit: describe(train), tune: describe(calibration), check: describe(check) }, stressFamilies: stress, results };
process.stdout.write(`${JSON.stringify({ ...report, reportSha256: digest(report) }, null, 2)}\n`);
