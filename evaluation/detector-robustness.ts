// Offline only. Run with: npx --no-install tsx evaluation/detector-robustness.ts
import { analyze, scenarios, type Scenario, type Signal } from '../src/engine';

type Condition = 'nominal' | 'high-load' | 'transient' | 'recovering';
type Window = { scenario: Scenario; condition: Condition; samples: Signal[] };

function seededRandom(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

// Labels describe the injected episode, not whether any rule threshold fires.
// An alert is desired for an incident anywhere in the observed window, even if
// the last sample has recovered. A one-sample benign spike is not an incident.
function generate(seed: number, perScenario: number, conditions: readonly Condition[]): Window[] {
  const random = seededRandom(seed);
  const uniform = (min: number, max: number) => min + (max - min) * random();
  return conditions.flatMap(condition => scenarios.flatMap(scenario =>
    Array.from({ length: perScenario }, () => {
      const highLoad = condition !== 'nominal';
      const latency = uniform(85, highLoad ? 390 : 260);
      const errors = uniform(0.05, highLoad ? 2.8 : 1.5);
      const cpu = uniform(25, highLoad ? 86 : 70);
      const requests = uniform(500, 1800);
      const onset = Math.floor(uniform(4, 8));
      const amplitude = uniform(0.35, 1.25);
      const spikeAt = Math.floor(uniform(4, 12));
      const spike = Math.floor(uniform(0, 3));
      const samples = Array.from({ length: 12 }, (_, i): Signal => {
        const ramp = Math.min(1, Math.max(0, (i - onset + 1) / 3));
        const strength = amplitude * ramp * (condition === 'recovering' && i >= 10 ? 0.1 : 1);
        const transient = condition === 'transient' && i === spikeAt;
        return {
          time: `00:${String(i * 5).padStart(2, '0')}`,
          latency: Math.max(0, latency + uniform(-45, 45) + strength *
            (scenario === 'latency' ? 260 : scenario === 'saturation' ? 110 : 0) +
            (transient && spike === 0 ? 340 : 0)),
          errors: Math.max(0, errors + uniform(-0.65, 0.65) +
            (scenario === 'errors' ? 5.3 * strength : 0) + (transient && spike === 1 ? 6 : 0)),
          cpu: Math.min(100, Math.max(0, cpu + uniform(-8, 8) + strength *
            (scenario === 'saturation' ? 33 : scenario === 'latency' ? 8 : 0) +
            (transient && spike === 2 ? 34 : 0))),
          requests: Math.max(0, requests + uniform(-130, 130) - (scenario === 'errors' ? 220 * strength : 0)),
        };
      });
      return { scenario, condition, samples };
    })));
}

const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
const metrics = ['latency', 'errors', 'cpu', 'requests'] as const;
function features(samples: Signal[]) {
  return metrics.flatMap(metric => {
    const values = samples.map(sample => sample[metric]);
    const early = mean(values.slice(0, 4));
    const late = values.slice(4);
    const rolling = late.slice(2).map((_, i) => mean(late.slice(i, i + 3)));
    return [values[values.length - 1], mean(late) - early, Math.max(...rolling) - early,
      Math.min(...rolling) - early];
  });
}

const isIncident = (window: Window) => window.scenario !== 'healthy';
const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));
const dot = (a: number[], b: number[]) => a.reduce((sum, value, i) => sum + value * b[i], 0);
function train(windows: Window[]) {
  const raw = windows.map(({ samples }) => features(samples));
  const centers = raw[0].map((_, j) => mean(raw.map(row => row[j])));
  const scales = centers.map((center, j) => Math.sqrt(mean(raw.map(row => (row[j] - center) ** 2))) || 1);
  const normalize = (row: number[]) => [1, ...row.map((value, j) => (value - centers[j]) / scales[j])];
  const rows = raw.map(normalize);
  const labels = windows.map(window => Number(isIncident(window)));
  const weights = Array<number>(centers.length + 1).fill(0);
  // Fixed full-batch gradient descent, L2-regularized except for the intercept.
  for (let step = 0; step < 400; step++) {
    const gradient = weights.map(() => 0);
    rows.forEach((row, i) => {
      const residual = sigmoid(dot(weights, row)) - labels[i];
      row.forEach((value, j) => { gradient[j] += residual * value; });
    });
    weights.forEach((value, j) => {
      weights[j] -= 0.15 * (gradient[j] / rows.length + (j === 0 ? 0 : 0.01 * value));
    });
  }
  return (samples: Signal[]) => sigmoid(dot(weights, normalize(features(samples))));
}

function summarize(labels: boolean[], predictions: boolean[]) {
  let tp = 0, tn = 0, fp = 0, fn = 0;
  labels.forEach((label, i) => {
    if (label && predictions[i]) tp++;
    else if (!label && !predictions[i]) tn++;
    else if (predictions[i]) fp++;
    else fn++;
  });
  const recall = tp / (tp + fn);
  const specificity = tn / (tn + fp);
  return { tp, tn, fp, fn, precision: tp + fp ? tp / (tp + fp) : null, recall,
    specificity, falseAlarmRate: fp / (tn + fp), balancedAccuracy: (recall + specificity) / 2 };
}

const splits = {
  train: { seed: 20261125, perScenario: 160, conditions: ['nominal', 'high-load'] },
  validation: { seed: 2458317, perScenario: 80, conditions: ['nominal', 'high-load'] },
  final: { seed: 37642109, perScenario: 100, conditions: ['nominal', 'high-load', 'transient', 'recovering'] },
} as const;
const training = generate(splits.train.seed, splits.train.perScenario, splits.train.conditions);
const validation = generate(splits.validation.seed, splits.validation.perScenario, splits.validation.conditions);
const score = train(training);
const validationScores = validation.map(({ samples }) => score(samples));
const validationLabels = validation.map(isIncident);
// Maximize validation balanced accuracy. Ties favor the higher threshold.
const candidates = Array.from({ length: 19 }, (_, i) => (i + 1) / 20).map(threshold => ({
  threshold,
  ...summarize(validationLabels, validationScores.map(value => value >= threshold)),
}));
const selected = candidates.sort((a, b) => b.balancedAccuracy - a.balancedAccuracy || b.threshold - a.threshold)[0];

// Freeze the model and operating point before generating or scoring final data.
const final = generate(splits.final.seed, splits.final.perScenario, splits.final.conditions);
const predictions = final.map(window => ({
  condition: window.condition,
  label: isIncident(window),
  learned: score(window.samples) >= selected.threshold,
  baseline: analyze(window.samples).severity !== 'healthy',
}));
function compare(rows: typeof predictions) {
  const labels = rows.map(row => row.label);
  const learned = summarize(labels, rows.map(row => row.learned));
  const baseline = summarize(labels, rows.map(row => row.baseline));
  return { n: rows.length, learned, baseline, balancedAccuracyDelta: learned.balancedAccuracy - baseline.balancedAccuracy };
}

console.log(JSON.stringify({
  scope: 'Synthetic binary window-level incident detection; not production telemetry or a severity evaluation',
  splits,
  trainingWindows: training.length,
  validationWindows: validation.length,
  validationSelection: selected,
  final: compare(predictions),
  finalByCondition: Object.fromEntries(splits.final.conditions.map(condition =>
    [condition, compare(predictions.filter(row => row.condition === condition))])),
}, null, 2));
