// Standalone synthetic CPU-load benchmark: npx tsx evaluation/early-warning.ts
export {};

const seed = 20261125;
const samples = 120;
const trials = 24;
const history = 8;
const horizon = 6;
const threshold = 85;

const conditions = [
  { name: 'stable', load: () => 65 },
  { name: 'gradual rise', load: (t: number) => 65 + Math.max(0, t) * 1.6 },
  { name: 'abrupt jump', load: (t: number) => (t < 16 ? 65 : 95) },
  { name: 'rise then recovery', load: (t: number) => 65 + 1.7 * Math.max(0, Math.min(t, 20 - t)) },
];

const models = [
  { name: 'persistence', forecastPeak: (window: number[]) => window[history - 1] },
  {
    name: 'linear trend',
    forecastPeak(window: number[]) {
      const center = (history - 1) / 2;
      const mean = window.reduce((sum, value) => sum + value, 0) / history;
      const slope = window.reduce((sum, value, i) => sum + (i - center) * (value - mean), 0)
        / window.reduce((sum, _, i) => sum + (i - center) ** 2, 0);
      return mean + slope * (center + (slope > 0 ? horizon : 1));
    },
  },
];

function randomStream(initial: number) {
  let state = initial;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

function score(series: number[][], forecastPeak: (window: number[]) => number) {
  let hits = 0;
  let misses = 0;
  let falseAlarms = 0;
  let negatives = 0;
  let warnedRuns = 0;
  let eventRuns = 0;
  let totalLead = 0;
  for (const values of series) {
    const crossing = values.findIndex((value) => value >= threshold);
    if (crossing >= 0) eventRuns++;
    let firstHit: number | undefined;
    // Score only before the first incident, with a complete future label window.
    for (let t = history - 1; t < samples - horizon && (crossing < 0 || t < crossing); t++) {
      const actual = crossing >= 0 && crossing <= t + horizon;
      const warning = forecastPeak(values.slice(t - history + 1, t + 1)) >= threshold;
      if (actual) {
        if (warning) {
          hits++;
          firstHit ??= t;
        } else misses++;
      } else {
        negatives++;
        if (warning) falseAlarms++;
      }
    }
    if (firstHit !== undefined) {
      warnedRuns++;
      totalLead += crossing - firstHit;
    }
  }
  const precision = hits + falseAlarms ? hits / (hits + falseAlarms) : null;
  const recall = hits + misses ? hits / (hits + misses) : null;
  const falseAlarmRate = negatives ? falseAlarms / negatives : null;
  const specificity = falseAlarmRate === null ? null : 1 - falseAlarmRate;
  return {
    hits, misses, falseAlarms, negatives, precision, recall, specificity, falseAlarmRate,
    balancedAccuracy: recall === null || specificity === null ? null : (recall + specificity) / 2,
    warnedRuns, eventRuns,
    meanLead: warnedRuns ? Number((totalLead / warnedRuns).toFixed(2)) : null,
  };
}

const rows = conditions.flatMap(({ name, load }, condition) => {
  // Separate seeded streams and trajectories; both models see the same trials.
  const series = Array.from({ length: trials }, (_, trial) => {
    const random = randomStream(seed + (condition * trials + trial) * 7919);
    const onset = 35 + Math.floor(random() * 25);
    return Array.from({ length: samples }, (_, t) =>
      Math.max(0, Math.min(100, load(t - onset) + (random() - 0.5) * 8)));
  });
  return models.map(({ name: model, forecastPeak }) => ({ condition: name, model, ...score(series, forecastPeak) }));
});

console.log(JSON.stringify({ synthetic: true, seed, trialsPerCondition: trials, samples, history, horizon, threshold, rows }, null, 2));
