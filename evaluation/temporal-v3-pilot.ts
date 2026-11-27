import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chronoBaseline, shipped, type Lane, type Samples } from './temporal-selector';
import { temporalRequest } from './temporal-v3';

const cases: [string, Samples, Lane | null][] = [
  ['persistent-lead', [[390, 1, 60], [410, 1, 60], [445, 6, 60], [470, 8, 60]], 0],
  ['late-cpu-spike', [[210, 6, 64], [212, 8, 64], [214, 9, 93]], 1],
  ['conflicting', [[420, 6, 58], [430, 7, 58], [440, 8, 58]], null],
  ['recovery', [[390, 1, 60], [401, 1, 60], [220, 1, 60]], null],
  ['healthy', [[210, 1, 60], [220, 1, 60]], null],
  ['insufficient', [[null, 1, 60], [410, 1, 60]], null],
];
type Choice = Lane | null;
type Row = { lane: Choice; x: number[] };

function features(samples: Samples): Row[] {
  const { candidates } = temporalRequest(samples);
  return [{ lane: null, x: [0, 0, 0, 0] }, ...candidates.map(c => ({
    lane: c.lane,
    x: [1, c.streak / 12, c.breaches / 12, c.direction],
  }))];
}

// Shared linear scores with a fixed zero logit for abstention. No lane IDs or case IDs as features.
export function fitPilot(training: readonly { samples: Samples; expected: Choice }[]) {
  const examples = training.map(({ samples, expected }) => ({ rows: features(samples), expected }))
    .filter(({ rows, expected }) => rows.length > 1 && rows.some(row => row.lane === expected));
  const weights = [0, 0, 0, 0];
  const score = (row: Row) => row.x.reduce((sum, value, j) => sum + value * weights[j], 0);
  for (let step = 0; step < 200 && examples.length; step++) {
    const gradient = weights.map(w => 0.1 * w);
    for (const { rows, expected } of examples) {
      const scores = rows.map(score);
      const max = Math.max(...scores);
      const masses = scores.map(s => Math.exp(s - max));
      const total = masses.reduce((a, b) => a + b, 0);
      rows.forEach((row, i) => row.x.forEach((value, j) => {
        gradient[j] += (masses[i] / total - Number(row.lane === expected)) * value / examples.length;
      }));
    }
    weights.forEach((w, j) => { weights[j] = w - 0.5 * gradient[j]; });
  }
  return (samples: Samples): Choice => {
    const ranked = features(samples).map(row => ({ lane: row.lane, score: score(row) }))
      .sort((a, b) => b.score - a.score);
    return ranked[1] && ranked[0].score - ranked[1].score > 1e-9 ? ranked[0].lane : null;
  };
}

export function runPilot() {
  const rows = cases.map(([id, samples, expected], index) => {
    const training = cases.filter((_, other) => index !== other).map(([, samples, expected]) => ({ samples, expected }));
    const fitStart = performance.now();
    const predict = fitPilot(training);
    const fitMs = performance.now() - fitStart;
    const predictStart = performance.now();
    const learned = predict(samples);
    const predictMs = performance.now() - predictStart;
    return { id, expected, learned, shipped: shipped(samples), chronology: chronoBaseline(samples), fitMs, predictMs };
  });
  const summarize = (key: 'learned' | 'shipped' | 'chronology') => ({
    correct: rows.filter(row => row[key] === row.expected).length,
    selected: rows.filter(row => row[key] !== null).length,
    wrongSelections: rows.filter(row => row[key] !== null && row[key] !== row.expected).length,
    missedSelections: rows.filter(row => row[key] === null && row.expected !== null).length,
  });
  const metrics = { learned: summarize('learned'), shipped: summarize('shipped'), chronology: summarize('chronology') };
  const improved = [metrics.shipped, metrics.chronology].every(baseline =>
    metrics.learned.correct > baseline.correct && metrics.learned.wrongSelections <= baseline.wrongSelections);
  return { protocol: 'six development cases, leave-one-case-out; exploratory only', rows, metrics,
    gate: 'stop', reason: improved ? 'pilot too small to qualify' : 'no demonstrated improvement over both baselines; pilot too small to qualify' };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  console.log(JSON.stringify(runPilot(), null, 2));
}
