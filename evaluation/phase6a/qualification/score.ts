// Dispatch the same blinded observations to each frozen candidate. Grading is a
// separate process so no family, case ID or future observation reaches any arm.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { canonicalInstant } from '../hybrid/transport';
import { chronoBaseline, shipped } from '../../temporal-selector';

const root = fileURLToPath(new URL('.', import.meta.url));
const [stage, destination, representation = 'raw'] = process.argv.slice(2);
if (!['raw', 'canonical-utc'].includes(representation)) throw Error('Unknown clock representation');
if (!['numeric', 'hybrid', 'language'].includes(stage) || !destination) {
  throw Error('Usage: tsx score.ts numeric|hybrid|language output.json');
}
type Metric = 'latency' | 'errors' | 'cpu';
type Signal = Record<Metric | 'requests', number | null> & { time: string };
type Episode = { id: string; samples: Signal[] };
type Citation = { bin: number; metric: Metric; value: number };
type Decision = {
  investigation: Metric | null; citations: Citation[]; source: string; reason: string;
  explanation: string; llmAttempted?: boolean; llmAccepted?: boolean; llmMs?: number;
};
const wire = readFileSync(resolve(root, 'inputs.json'));
const manifest = JSON.parse(readFileSync(resolve(root, 'manifest.json'), 'utf8'));
if (createHash('sha256').update(wire).digest('hex') !== manifest.sha256.inputs) throw Error('Holdout bytes changed');
const episodes: Episode[] = JSON.parse(wire.toString());
if (representation === 'canonical-utc') {
  for (const { samples } of episodes) for (const row of samples) {
    const instant = Date.parse(row.time);
    if (!Number.isFinite(instant)) throw Error('Unparseable UTC observation');
    const normalized = canonicalInstant(row.time);
    if (!normalized) throw Error('Unknown timestamp provenance');
    row.time = normalized;
    if (instant !== Date.parse(row.time)) throw Error('UTC projection changed time');
  }
}
const metrics: Metric[] = ['latency', 'errors', 'cpu'];
const cuts = { latency: 450, errors: 5, cpu: 85 };
const directory = new URL('../', import.meta.url);
const load = (name: string) => import(new URL(name + '/inference.ts', directory).href);
const timings: Record<string, number[]> = {};
function recordTime(key: string, start: number) {
  (timings[key] ||= []).push(performance.now() - start);
}

function priorControls(prefix: Signal[]) {
  const tuples = prefix.map(row => [row.latency, row.errors, row.cpu] as const);
  const lane = (i: number | null) => i === null ? null : metrics[i];
  const legacy = { shipped: lane(shipped(tuples)), chronology: lane(chronoBaseline(tuples)) };
  const observed = prefix.slice(-3).every(row => metrics.every(m => row[m] !== null));
  if (!observed) return { ...legacy, matchedChronology: null };
  const starts = metrics.flatMap(metric => {
    let start = prefix.length;
    while (start > 0 && (prefix[start - 1][metric] ?? -Infinity) >= cuts[metric]) start--;
    return start <= prefix.length - 2 ? [{ metric, start }] : [];
  }).sort((a, b) => a.start - b.start);
  const choice = starts[0] && starts[0].start !== starts[1]?.start ? starts[0].metric : null;
  return { ...legacy, matchedChronology: choice };
}

function stripTiming(d: Decision) {
  const { llmMs, ...result } = d;
  if (d.llmAttempted && typeof llmMs === 'number') (timings.languageAttemptMs ||= []).push(llmMs);
  return result;
}
const records = [];
if (stage === 'numeric') {
  const { predict } = await load('ml');
  for (const { id, samples } of episodes) {
    const frames = [];
    for (let bin = 5; bin <= 23; bin++) {
      const prefix = samples.slice(0, bin + 1);
      const outcomes: Record<string, unknown> = {};
      for (const arm of ['ml', 'dl', 'fusion', 'rules', 'chronology']) {
        const start = performance.now();
        const prediction = predict(prefix, arm);
        recordTime(arm, start);
        const explanation = prediction.explanation;
        const intervention = explanation?.effects?.find((e: {metric: string}) =>
          e.metric === explanation.metric);
        if (intervention && Number.isFinite(intervention.replacement)) {
          const metric = intervention.metric as keyof Omit<Signal, 'time'>;
          const changed = prefix.map(row => row[metric] === null ? row :
            { ...row, [metric]: intervention.replacement });
          outcomes[arm] = { ...prediction, checkedCounterfactual: predict(changed, arm).probability };
        } else {
          outcomes[arm] = prediction;
        }
      }
      frames.push(outcomes);
    }
    records.push({ id, frames });
  }
} else {
  const model = await load('hybrid');
  for (const { id, samples } of episodes) {
    const prefix = samples.slice(0, 18);
    const start = performance.now();
    if (stage === 'language') {
      const decision: Decision = await model.assessLanguageHybrid(prefix);
      recordTime('language', start);
      records.push({ id, decision: stripTiming(decision) });
    } else {
      const decision: Decision = model.assessHybrid(prefix);
      recordTime('hybrid', start);
      let invoked = false;
      const fallback = model.safeFallback(prefix);
      const recovered: Decision = model.assessHybrid(prefix, { ranker: () => {
        invoked = true; throw Error('Qualification: injected ranker failure');
      } });
      const fields = (d: Decision) => JSON.stringify([d.investigation, d.citations, d.reason]);
      records.push({ id, decision: stripTiming(decision), controls: priorControls(prefix),
        probe: { invoked, exact: invoked ? fields(fallback) === fields(recovered) :
          fields(decision) === fields(recovered), safe: recovered.investigation === null } });
    }
  }
}
writeFileSync(destination, JSON.stringify(records));
writeFileSync(destination + '.timing.json', JSON.stringify(timings));
