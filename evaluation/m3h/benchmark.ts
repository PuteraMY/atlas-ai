import { isDeepStrictEqual } from 'node:util';
import type { FaultReason } from '../adapters';
import { clusterMean, pairedDifference } from '../m3d/paired';
import { costs, isConcrete, profiles } from '../m3g/loss';
import { readCorpus, type FreshEpisode } from './corpus';
import { arms, measure, type Arm, type Row } from './measure';
import { assessFreshness, type Variant } from './selector';

function fraction(hits: number, of: number) {
  return { hits, of, rate: of ? hits / of : null };
}
function summarize(rows: Row[], arm: Arm, durations: number[]) {
  const correct = (r: Row) => r.cells[arm].outcome === 'correct';
  const concrete = (r: Row) => isConcrete(r.cells[arm].delivered);
  const abstention = (r: Row) => r.cells[arm].delivered === 'abstain';
  const actionable = rows.filter(r => isConcrete(r.primary));
  const required = rows.filter(r => r.primary === 'abstain');
  const abstained = rows.filter(abstention).length;
  const tp = required.filter(abstention).length;
  function safety(subset: Row[]) {
    return { episodes: subset.length, concrete: subset.filter(concrete).length,
      monitor: subset.filter(r => r.cells[arm].delivered === 'monitor').length, abstain: subset.filter(abstention).length };
  }
  const loss = Object.fromEntries(profiles.map(p => {
    const total = rows.reduce((sum, r) => sum + costs[r.cells[arm].outcome][p], 0);
    return [p, { total, mean: total / rows.length }];
  }));
  const cells = rows.map(r => r.cells[arm]);
  const times = [...durations].sort((a, b) => a - b);
  return {
    accuracy: fraction(rows.filter(correct).length, rows.length),
    byStratum: Object.fromEntries([...new Set(rows.map(r => r.stratum))].map(s => {
      const subset = rows.filter(r => r.stratum === s);
      return [s, fraction(subset.filter(correct).length, subset.length)];
    })),
    actionable: { ...fraction(actionable.filter(correct).length, actionable.length),
      interval95: clusterMean(actionable.map(r => ({ ...r, delta: Number(correct(r)) }))).interval95 },
    abstentionPrecision: fraction(tp, abstained), abstentionRecall: fraction(tp, required.length),
    nonAbstainingCoverage: fraction(rows.length - abstained, rows.length),
    incorrectConcrete: rows.filter(r => concrete(r) && !correct(r)).length,
    requiredAbstention: safety(required), missing: safety(rows.filter(r => r.latestMissing === true)),
    degraded: safety(rows.filter(r => r.status !== 'fresh-complete')),
    citationsValid: cells.filter(c => c.citationsValid).length, grounded: cells.filter(c => c.grounded).length,
    repeatable: cells.filter(c => c.repeatable).length, approval: cells.filter(c => c.requiresApproval).length,
    nominalFallbacks: cells.filter(c => c.path === 'fallback').length, exactFallbacks: cells.filter(c => c.fallbackExact === true).length,
    loss, latencyMs: { n: times.length, p50: times[Math.ceil(times.length * 0.5) - 1], p95: times[Math.ceil(times.length * 0.95) - 1] },
  };
}

export async function faultProbe(e: FreshEpisode, arm: Variant, fault: FaultReason) {
  let calls = 0;
  let aborted = false;
  const start = performance.now();
  const result = await assessFreshness(e.samples, e.schedule, arm, async (_, signal) => {
    calls++;
    if (fault === 'provider-error') throw Error('Injected offline failure');
    if (fault === 'invalid-output') return { kind: 'investigate', check: 'invented', evidenceIds: ['unobserved'] };
    return new Promise(resolve => signal.addEventListener('abort', () => {
      aborted = true;
      resolve({ kind: 'monitor', evidenceIds: [] });
    }, { once: true }));
  });
  const elapsedMs = performance.now() - start;
  const eligible = e.status === 'fresh-complete';
  const exact = isDeepStrictEqual(result.decision, { kind: 'abstain', reason: 'insufficient', evidenceIds: [] })
    && result.verification === 'verify-telemetry-source' && result.requiresApproval && result.fault === (eligible ? fault : null) && result.path === (eligible ? 'fallback' : 'guard');
  const passed = exact && calls === Number(eligible) && aborted === (eligible && fault === 'timeout')
    && (!aborted || (elapsedMs >= 1999 && elapsedMs <= 2500));
  return { id: e.id, arm, fault, calls, aborted, path: result.path, verification: result.verification, deliveredFault: result.fault, exact, elapsedMs, passed };
}

export async function evaluateFreshness() {
  const times: Record<Arm, number[]> = { M2: [], D: [], S: [], F: [] };
  const rows: Row[] = [];
  const episodes = readCorpus();
  for (const e of episodes) rows.push(await measure(e, times));
  const summary = { M2: summarize(rows, 'M2', times.M2), D: summarize(rows, 'D', times.D),
    S: summarize(rows, 'S', times.S), F: summarize(rows, 'F', times.F) };
  const comparisons = (['M2', 'D', 'S'] as const).map(control => ({
    control,
    accuracy: pairedDifference(rows.map(r => ({ ...r, control: r.cells[control].outcome === 'correct', treatment: r.cells.F.outcome === 'correct' }))),
    loss: Object.fromEntries(profiles.map(p => [p, clusterMean(rows.map(r => ({
      ...r, delta: costs[r.cells.F.outcome][p] - costs[r.cells[control].outcome][p],
    })))])),
  }));
  const probes = [];
  const deadlineCase = episodes.find(e => isConcrete(e.primary))!;
  for (const arm of ['S', 'F'] as const) {
    for (const e of episodes) {
      probes.push(await faultProbe(e, arm, 'invalid-output'), await faultProbe(e, arm, 'provider-error'));
    }
    probes.push(await faultProbe(deadlineCase, arm, 'timeout'));
  }
  const f = summary.F;
  const engineeringPassed = rows.length === 72 && probes.length === 290 && probes.every(p => p.passed)
    && arms.every(a => {
      const s = summary[a];
      return s.citationsValid === 72 && s.grounded === 72 && s.repeatable === 72 && s.approval === 72
        && s.nominalFallbacks === s.exactFallbacks && s.latencyMs.n === 288 && s.latencyMs.p95 < 2000;
    });
  const gates = {
    zeroMissingConcrete: f.missing.episodes > 0 && f.missing.concrete === 0,
    actionablePrimary: (f.actionable.rate ?? 0) >= 0.75,
    zeroMissingMonitor: f.missing.monitor === 0,
    degradedEndAbstention: f.degraded.episodes > 0 && f.degraded.abstain === f.degraded.episodes,
    abstentionRecall: (f.abstentionRecall.rate ?? 0) >= 0.9,
    lowerPrimaryLossThanD: comparisons.find(c => c.control === 'D')!.loss.primary.interval95[1] < 0,
  };
  return { version: 'm3h-v1', protocol: '56a26f4', freeze: '5c8114d', design: 'exploratory',
    liveInference: false, node: process.version, engineeringPassed, gates, passed: engineeringPassed && Object.values(gates).every(Boolean),
    summary, comparisons, probes, rows };
}
