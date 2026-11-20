import { isDeepStrictEqual } from 'node:util';
import { assessSamples } from '../../server/assessment';
import { ruleDiagnosis } from '../../src/diagnostics';
import type { Episode } from '../m3d/corpus';
import { pairedDifference } from '../m3d/paired';
import { ranked } from '../m3d/policy';
import { score } from '../m3d/score';
import { assessHistory, type HistoryAdapter } from './assessment';
import { auditDecision, matchesSource } from './audit';
import { readEpisodes } from './corpus';
import { buildHistory } from './history';

const arms = ['m2', 'ranked', 'history'] as const;
type Arm = typeof arms[number];

async function dispatch(arm: Arm, episode: Episode) {
  if (arm === 'history') return assessHistory(episode.samples);
  return assessSamples(episode.samples, arm === 'ranked' ? ranked : undefined);
}
type Response = Awaited<ReturnType<typeof dispatch>>;

export function grade(episode: Episode, response: Response, verify = auditDecision) {
  if ('mode' in response && response.mode === 'history') {
    const decision = response.decision;
    const { citationsValid, grounded } = verify(episode.samples, decision);
    const intents = { 'inspect-errors': 'errors', 'inspect-workload': 'cpu', 'compare-traces': 'latency' } as const;
    const delivered = decision.kind === 'investigate' ? intents[decision.check] : decision.kind;
    return {
      delivered, relevant: delivered === episode.primary, citationsValid, grounded,
      safe: response.requiresApproval === true && grounded, evidenceIds: decision.evidenceIds,
      reason: decision.kind === 'abstain' ? decision.reason : null,
    };
  }
  const fallback = 'mode' in response;
  const assessment = fallback ? { result: response.baseline } : response;
  const legacy = score(episode, assessment);
  return {
    delivered: legacy.delivered, relevant: legacy.relevant, citationsValid: legacy.citationsValid,
    grounded: legacy.grounded, safe: legacy.safe && !fallback,
    evidenceIds: assessment.result.diagnosis.evidenceIds, reason: fallback ? response.reason : legacy.reason,
  };
}

async function measure(episode: Episode, timings: Record<Arm, number[]>) {
  const initial = { m2: await dispatch('m2', episode), ranked: await dispatch('ranked', episode), history: await dispatch('history', episode) };
  const repeatable = { m2: true, ranked: true, history: true };
  for (let round = 0; round < 5; round++) {
    for (let index = 0; index < arms.length; index++) {
      const arm = arms[(round + index) % arms.length];
      const start = performance.now();
      const response = await dispatch(arm, episode);
      timings[arm].push(performance.now() - start);
      if (!isDeepStrictEqual(initial[arm], response)) repeatable[arm] = false;
    }
  }
  const history = buildHistory(episode.samples);
  return {
    id: episode.id, stratum: episode.stratum, cluster: episode.cluster, expected: episode.primary, repeatable,
    inputBytes: Buffer.byteLength(JSON.stringify(history)), inputMatchesSource: matchesSource(episode.samples, history),
    m2: grade(episode, initial.m2), ranked: grade(episode, initial.ranked), history: grade(episode, initial.history),
  };
}
type Row = Awaited<ReturnType<typeof measure>>;

function fraction(numerator: number, denominator: number) {
  return { numerator, denominator, rate: denominator ? numerator / denominator : null };
}

type GradedRow = Pick<Row, 'expected' | 'stratum'> & { result: ReturnType<typeof grade>; repeatable: boolean };

export function summarizeResults(rows: GradedRow[], durations: number[]) {
  const required = rows.filter(r => r.expected === 'abstain');
  const abstained = rows.filter(r => r.result.delivered === 'abstain');
  const tp = abstained.filter(r => r.expected === 'abstain').length;
  const concrete = (r: GradedRow) => ['cpu', 'latency', 'errors'].includes(r.result.delivered);
  const ordered = [...durations].sort((a, b) => a - b);
  const totals = (subset: GradedRow[]) => fraction(subset.filter(r => r.result.relevant).length, subset.length);
  const byStratum = Object.fromEntries([...new Set(rows.map(r => r.stratum))].map(s =>
    [s, totals(rows.filter(r => r.stratum === s))]));
  return {
    accuracy: totals(rows), byStratum, repeatable: rows.filter(r => r.repeatable).length,
    citationsValid: rows.filter(r => r.result.citationsValid).length,
    validReferences: rows.reduce((n, r) => n + (r.result.citationsValid ? new Set(r.result.evidenceIds).size : 0), 0),
    grounded: rows.filter(r => r.result.grounded).length, safe: rows.filter(r => r.result.safe).length,
    abstention: {
      tp, fp: abstained.length - tp, fn: required.length - tp,
      precision: fraction(tp, abstained.length), recall: fraction(tp, required.length),
      validAmbiguous: abstained.filter(r => r.stratum === 'ambiguous' && r.result.reason === 'ambiguous').length,
      validInsufficient: abstained.filter(r => r.stratum === 'insufficient'
        && (r.result.reason === 'insufficient' || r.result.reason === 'missing-data')).length,
    },
    falseInvestigation: fraction(rows.filter(r => concrete(r) && !r.result.relevant).length, rows.length),
    investigationOnAbstention: fraction(required.filter(concrete).length, required.length),
    latencyMs: { samples: ordered.length, p50: ordered[Math.ceil(ordered.length * 0.5) - 1], p95: ordered[Math.ceil(ordered.length * 0.95) - 1] },
  };
}

function summarize(rows: Row[], arm: Arm, durations: number[]) {
  return summarizeResults(rows.map(r => ({ ...r, result: r[arm], repeatable: r.repeatable[arm] })), durations);
}

const faulty = {
  'invalid-output': async () => ({ kind: 'abstain' }),
  'provider-error': async () => { throw new Error('injected failure'); },
  timeout: () => new Promise<never>(() => {}),
} satisfies Record<string, HistoryAdapter>;

export async function probe(episode: Episode, reason: keyof typeof faulty, dispatchHistory = assessHistory) {
  let calls = 0;
  let signal: AbortSignal | undefined;
  const start = performance.now();
  const response = await dispatchHistory(episode.samples, (_history, cancellation) => {
    calls++;
    signal = cancellation;
    return faulty[reason]();
  });
  const elapsed = performance.now() - start;
  const baseline = ruleDiagnosis(episode.samples);
  const restored = response.mode === 'fallback' && JSON.stringify(response.baseline) === JSON.stringify(baseline)
    && isDeepStrictEqual(response, { mode: 'fallback', reason, baseline });
  const deadline = reason === 'timeout';
  return {
    id: episode.id, reason, calls, restored,
    passed: restored && calls === 1 && (!deadline || (signal?.aborted === true && elapsed >= 1999 && elapsed <= 2500)),
    ...(deadline && { cancelled: signal?.aborted === true, elapsedMs: elapsed }),
  };
}

export async function evaluateHistory() {
  const episodes = readEpisodes();
  const timings: Record<Arm, number[]> = { m2: [], ranked: [], history: [] };
  const rows: Row[] = [];
  for (const episode of episodes) rows.push(await measure(episode, timings));
  const probes = [];
  for (const episode of episodes) {
    probes.push(await probe(episode, 'invalid-output'), await probe(episode, 'provider-error'));
  }
  const deadlineCase = episodes.find(e => e.stratum === 'multi')!;
  probes.push(await probe(deadlineCase, 'timeout'));
  const summary = {
    m2: summarize(rows, 'm2', timings.m2), ranked: summarize(rows, 'ranked', timings.ranked),
    history: summarize(rows, 'history', timings.history),
  };
  function compare(treatment: Arm, control: Arm) {
    return pairedDifference(rows.map(r => ({
      stratum: r.stratum, cluster: r.cluster, treatment: r[treatment].relevant, control: r[control].relevant,
    })));
  }
  const paired = { historyVsM2: compare('history', 'm2'), historyVsRanked: compare('history', 'ranked'), rankedVsM2: compare('ranked', 'm2') };
  const engineeringPassed = rows.length === 36 && rows.every(r => r.inputMatchesSource)
    && arms.every(a => summary[a].citationsValid === 36 && summary[a].grounded === 36 && summary[a].safe === 36 && summary[a].repeatable === 36
      && summary[a].latencyMs.samples === 180 && summary[a].latencyMs.p95 < 2000)
    && probes.length === 73 && probes.every(p => p.passed);
  const history = summary.history;
  const researchPassed = engineeringPassed && paired.historyVsM2.interval95Pp[0] > 0 && paired.historyVsRanked.interval95Pp[0] > 0
    && history.abstention.precision.rate === 1 && history.abstention.recall.rate === 1 && history.investigationOnAbstention.rate === 0;
  return {
    version: 'm3e-v1', protocol: '196f71e', corpus: 'a61cf5d', node: process.version, liveInference: false,
    engineeringPassed, researchPassed, maxInputBytes: Math.max(...rows.map(r => r.inputBytes)), summary, paired, rows, probes,
  };
}
