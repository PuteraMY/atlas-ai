// Standalone synthetic CPU-load benchmark: npx tsx evaluation/early-warning.ts
export {};

const calibrationSeed = 20261125;
const finalSeed = 97431083;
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

type Forecast = (window: number[]) => number;

const baselines = [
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

function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return (sorted[mid] + sorted[Math.floor((sorted.length - 1) / 2)]) / 2;
}

function robustTrend(minSlope: number, projection: number): Forecast {
  return (window) => {
    const early = median(window.slice(0, 3));
    const middle = median(window.slice(3, 5));
    const recent = median(window.slice(5));
    // Require growth across both intervals; a flattening or reversal falls back
    // to smoothed persistence. The recent block is centered one sample back.
    const slope = Math.min(middle - early, recent - middle) / 2.5;
    return slope >= minSlope ? recent + slope * (projection + 1) : recent;
  };
}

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
    for (let t = history - 1; t < values.length - horizon && (crossing < 0 || t < crossing); t++) {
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

function cohort(seed: number) {
  return conditions.map(({ name, load }, condition) => ({
    name,
    series: Array.from({ length: trials }, (_, trial) => {
      const random = randomStream(seed + (condition * trials + trial) * 7919);
      const onset = 35 + Math.floor(random() * 25);
      return Array.from({ length: samples }, (_, t) =>
        Math.max(0, Math.min(100, load(t - onset) + (random() - 0.5) * 8)));
    }),
  }));
}

function evaluate(data: ReturnType<typeof cohort>, forecastPeak: Forecast) {
  return {
    pooled: score(data.flatMap(({ series }) => series), forecastPeak),
    rows: data.map(({ name, series }) => ({ condition: name, ...score(series, forecastPeak) })),
  };
}

const calibrationData = cohort(calibrationSeed);
const calibration = [0.25, 0.5, 0.75, 1].flatMap((minSlope) =>
  [3, 4, 5, horizon].map((projection) => {
    const metrics = evaluate(calibrationData, robustTrend(minSlope, projection));
    return { minSlope, projection, ...metrics };
  }));
// Choose on calibration only. Ties prefer lower recovery FAR, then grid order.
const selected = [...calibration].sort((a, b) =>
  (b.pooled.balancedAccuracy ?? -1) - (a.pooled.balancedAccuracy ?? -1)
  || (a.rows[3].falseAlarmRate ?? 1) - (b.rows[3].falseAlarmRate ?? 1))[0];
const finalData = cohort(finalSeed);
const models = [...baselines, {
  name: 'robust trend',
  forecastPeak: robustTrend(selected.minSlope, selected.projection),
}];

console.log(JSON.stringify({
  synthetic: true, trialsPerCondition: trials, samples, history, horizon, threshold,
  calibration: {
    seed: calibrationSeed,
    objective: 'Maximize pooled balanced accuracy, then minimize recovery false-alarm rate; remaining ties use grid order',
    baselines: baselines.map(({ name, forecastPeak }) => ({ model: name, ...evaluate(calibrationData, forecastPeak) })),
    candidates: calibration.map(({ rows, ...candidate }) => ({ ...candidate, recovery: rows[3] })),
    selected: { minSlope: selected.minSlope, projection: selected.projection },
  },
  final: {
    seed: finalSeed,
    models: models.map(({ name, forecastPeak }) => ({ model: name, ...evaluate(finalData, forecastPeak) })),
  },
  limitations: [
    'Synthetic load and bounded noise only; final trials share the calibration generator, not production telemetry.',
    'Scores cover overlapping pre-first-crossing windows. Mean lead is conditional on warned runs.',
    'Abrupt jumps have no modeled precursor; recovery runs can still cross the threshold due to noise.',
    'No deployment claim: fewer false alarms alone do not establish improvement if recall or lead falls.',
  ],
}, null, 2));
