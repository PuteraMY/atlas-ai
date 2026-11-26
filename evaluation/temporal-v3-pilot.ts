import { selectTemporal } from './temporal-v3';
import type { Lane, Samples } from './temporal-selector';

const cases: [string, Samples, Lane | null][] = [
  ['persistent-lead', [[390, 1, 60], [410, 1, 60], [445, 6, 60], [470, 8, 60]], 0],
  ['late-cpu-spike', [[210, 6, 64], [212, 8, 64], [214, 9, 93]], 1],
  ['conflicting', [[420, 6, 58], [430, 7, 58], [440, 8, 58]], null],
  ['recovery', [[390, 1, 60], [401, 1, 60], [220, 1, 60]], null],
  ['healthy', [[210, 1, 60], [220, 1, 60]], null],
  ['insufficient', [[null, 1, 60], [410, 1, 60]], null],
];
const model = process.argv[2] ?? 'qwen2.5:0.5b';
const constrained = !process.argv.includes('--plain');
for (const [id, samples, expected] of cases) {
  console.log(JSON.stringify({ id, expected, model, constrained, ...await selectTemporal(samples, model, { constrained }) }));
}
