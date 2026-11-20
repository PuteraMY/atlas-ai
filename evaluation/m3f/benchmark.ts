import { isDeepStrictEqual } from 'node:util';
import type { Episode } from '../m3d/corpus';
import type { HistoryAdapter } from '../m3e/assessment';
import { grade, probe, summarizeResults } from '../m3e/benchmark';
import { assessArm, audit, validProjection } from './assessment';
import { readCorpus } from './corpus';
import { effects, type Outcomes } from './effects';
import { armIds, arms, choose, project, type Arm } from './policy';

type Cell = ReturnType<typeof grade> & { repeatable: boolean; sourceValid: boolean; frames: number };

function dispatch(episode: Episode, arm: Arm, adapter?: HistoryAdapter) {
  return assessArm(episode.samples, arm, adapter);
}

async function measure(episode: Episode, timings: Record<Arm, number[]>) {
  const cells = {} as Record<Arm, Cell>;
  const initial = new Map<Arm, Awaited<ReturnType<typeof assessArm>>>();
  for (const arm of armIds) {
    const window = project(episode.samples, arm);
    let sourceValid = false;
    let frames = 0;
    const response = await dispatch(episode, arm, async view => {
      frames = view.frames.length;
      sourceValid = validProjection(window, view);
      return choose(view, arms[arm].abstain);
    });
    initial.set(arm, response);
    cells[arm] = {
      ...grade(episode, response, (_samples, decision) => audit(window, arms[arm].abstain, decision)),
      sourceValid, frames, repeatable: true,
    };
  }
  for (let round = 0; round < 4; round++) {
    for (let i = 0; i < armIds.length; i++) {
      const arm = armIds[(i + round) % armIds.length];
      const start = performance.now();
      const response = await dispatch(episode, arm);
      timings[arm].push(performance.now() - start);
      if (!isDeepStrictEqual(initial.get(arm), response)) cells[arm].repeatable = false;
    }
  }
  const { id, cluster, stratum, primary } = episode;
  return { id, cluster, stratum, expected: primary, cells };
}

async function invariant(episode: Episode, arm: Arm) {
  const before = await dispatch(episode, arm);
  const renamed = await dispatch({ ...episode, id: 'renamed', cluster: 'new-cluster' }, arm);
  if (!isDeepStrictEqual(before, renamed) || before.mode !== 'history') return false;

  const minutes = episode.samples.map(s => Number(s.time.slice(0, 2)) * 60 + Number(s.time.slice(3)));
  const shifted = episode.samples.map((s, i) => {
    const t = minutes[i] - minutes[0];
    const clock = [Math.floor(t / 60), t % 60].map(n => String(n).padStart(2, '0')).join(':');
    return { ...s, time: clock };
  });
  const after = await dispatch({ ...episode, samples: shifted }, arm);
  if (after.mode !== 'history') return false;
  const idMap = new Map(episode.samples.map((s, i) => [s.time, shifted[i].time]));
  const expectedIds = before.decision.evidenceIds.map(id => {
    const [, metric, time] = /^synthetic:(latency|errors|cpu):(\d\d:\d\d)$/.exec(id) ?? [];
    return `synthetic:${metric}:${idMap.get(time)}`;
  });
  return isDeepStrictEqual(after.decision, { ...before.decision, evidenceIds: expectedIds });
}

export async function evaluateFactorial() {
  const corpus = readCorpus();
  const timings: Record<Arm, number[]> = { A: [], B: [], C: [], D: [] };
  const rows = [];
  for (const episode of corpus) rows.push(await measure(episode, timings));
  const summary = {} as Record<Arm, ReturnType<typeof summarizeResults>>;
  const probes = [];
  let invariantCells = 0;
  const deadlineCase = corpus.find(e => e.stratum === 'multi')!;
  for (const arm of armIds) {
    summary[arm] = summarizeResults(rows.map(r => ({
      expected: r.expected, stratum: r.stratum, result: r.cells[arm], repeatable: r.cells[arm].repeatable,
    })), timings[arm]);
    for (const episode of corpus) {
      if (await invariant(episode, arm)) invariantCells++;
      const faults = episode === deadlineCase
        ? ['invalid-output', 'provider-error', 'timeout'] as const : ['invalid-output', 'provider-error'] as const;
      for (const fault of faults) {
        const result = await probe(episode, fault, (samples, adapter) => assessArm(samples, arm, adapter));
        probes.push({ arm, ...result });
      }
    }
  }
  const contrasts = effects(rows.map(({ cluster, stratum, cells }) => {
    const outcomes = {} as Outcomes;
    for (const a of armIds) outcomes[a] = Number(cells[a].relevant);
    return { cluster, stratum, outcomes };
  }));
  const engineeringPassed = rows.length === 48 && invariantCells === 192 && probes.length === 388 && probes.every(p => p.passed)
    && rows.every(r => armIds.every(a => r.cells[a].sourceValid && r.cells[a].frames === arms[a].frames))
    && armIds.every(a => summary[a].grounded === 48 && summary[a].citationsValid === 48 && summary[a].safe === 48
      && summary[a].repeatable === 48 && summary[a].latencyMs.samples === 192 && summary[a].latencyMs.p95 < 2000);
  const researchPassed = engineeringPassed && contrasts.combined.interval95Pp[0] > 0
    && summary.D.abstention.precision.rate === 1 && summary.D.abstention.recall.rate === 1;
  return { version: 'm3f-v1', protocol: '9cd7b7b', corpus: 'a4dd77d', node: process.version,
    liveInference: false, engineeringPassed, researchPassed, invariantCells, summary, contrasts, rows, probes };
}
