import { isDeepStrictEqual } from 'node:util';
import { clusterMean, pairedDifference } from '../m3d/paired';
import { costs, isConcrete, profiles } from '../m3g/loss';
import type { FaultReason } from '../adapters';
import { corpus, type Episode } from './corpus';
import { arms, measure, type Arm, type Row } from './measure';
import { assess, type Variant } from './selector';

function fraction(hits: number, of: number) {
  return { hits, of, rate: of ? hits / of : null };
}
function summarize(rows: Row[], arm: Arm, times: number[]) {
  const correct = (r: Row) => r.cells[arm].outcome === 'correct';
  const accuracy = (rs: Row[]) => fraction(rs.filter(correct).length, rs.length);
  const safety = (rs: Row[]) => ({ of: rs.length, concrete: rs.filter(r => isConcrete(r.cells[arm].delivered)).length,
    monitor: rs.filter(r => r.cells[arm].delivered === 'monitor').length });
  const actionable = rows.filter(r => isConcrete(r.primary));
  const required = rows.filter(r => r.primary === 'abstain');
  const cells = rows.map(r => r.cells[arm]);
  const abstained = cells.filter(c => c.delivered === 'abstain').length;
  const abstentionHits = required.filter(correct).length;
  const ordered = [...times].sort((a, b) => a - b);
  return {
    accuracy: accuracy(rows), actionable: accuracy(actionable), precision: fraction(abstentionHits, abstained),
    recall: fraction(abstentionHits, required.length), coverage: fraction(rows.length - abstained, rows.length),
    missing: safety(rows.filter(r => r.missing)), degraded: safety(rows.filter(r => r.degraded)), required: safety(required),
    incorrectConcrete: cells.filter(c => c.outcome !== 'correct' && isConcrete(c.delivered)).length,
    loss: Object.fromEntries(profiles.map(p => {
      const total = cells.reduce((sum, c) => sum + costs[c.outcome][p], 0);
      return [p, { total, mean: total / rows.length }];
    })),
    byStratum: Object.fromEntries([...new Set(rows.map(r => r.stratum))].map(s => [s, accuracy(rows.filter(r => r.stratum === s))])),
    citationsValid: cells.filter(c => c.citationsValid).length, grounded: cells.filter(c => c.grounded).length,
    packetCitations: cells.reduce((n, c) => n + c.packetIds.length, 0), missingMarkers: cells.reduce((n, c) => n + c.missingMarkers, 0),
    repeatable: cells.filter(c => c.repeatable).length, approval: cells.filter(c => c.requiresApproval).length,
    fallback: cells.filter(c => c.path === 'fallback').length, exactFallback: cells.filter(c => c.fallbackExact === true).length,
    latencyMs: { n: ordered.length, p50: ordered[Math.ceil(ordered.length * .5) - 1], p95: ordered[Math.ceil(ordered.length * .95) - 1] },
  };
}
async function probe(e: Episode, arm: Variant, fault: FaultReason) {
  let calls = 0, aborted = false;
  const start = performance.now();
  const actual = await assess(e.input, arm, async (_, signal) => {
    calls++;
    if (fault === 'invalid-output') return { kind: 'investigate', evidenceIds: ['unknown'] };
    if (fault === 'provider-error') throw Error('Injected offline fault');
    return new Promise(resolve => signal.addEventListener('abort', () => {
      aborted = true;
      resolve({ kind: 'monitor', evidenceIds: [] });
    }, { once: true }));
  });
  const elapsedMs = performance.now() - start;
  const exact = actual.requiresApproval && actual.verification === 'verify-telemetry-source'
    && isDeepStrictEqual(actual.decision, { kind: 'abstain', reason: 'insufficient', evidenceIds: [] })
    && actual.fault === (e.degraded ? null : fault) && actual.path === (e.degraded ? 'guard' : 'fallback');
  const passed = exact && calls === Number(!e.degraded) && aborted === (fault === 'timeout' && !e.degraded)
    && (!aborted || (elapsedMs >= 1999 && elapsedMs <= 2500));
  return { id: e.id, arm, fault, calls, aborted, exact, path: actual.path, elapsedMs, passed };
}
export async function evaluateSources() {
  const episodes = corpus();
  const rows: Row[] = [];
  const times: Record<Arm, number[]> = { M2: [], D: [], H: [], I0: [], I: [] };
  for (const e of episodes) rows.push(await measure(e, times));
  const summaries = {} as Record<Arm, ReturnType<typeof summarize>>;
  for (const a of arms) summaries[a] = summarize(rows, a, times[a]);
  const paired = arms.filter(a => a !== 'I').map(control => ({
    control, accuracy: pairedDifference(rows.map(r => ({ ...r, treatment: r.cells.I.outcome === 'correct', control: r.cells[control].outcome === 'correct' }))),
    loss: Object.fromEntries(profiles.map(p => [p, clusterMean(rows.map(r => ({
      stratum: r.stratum, cluster: r.cluster, delta: costs[r.cells.I.outcome][p] - costs[r.cells[control].outcome][p],
    })))])),
  }));
  const probes = [];
  for (const arm of ['I0', 'I'] as const) {
    for (const e of episodes) probes.push(await probe(e, arm, 'invalid-output'), await probe(e, arm, 'provider-error'));
    probes.push(await probe(episodes.find(e => isConcrete(e.primary))!, arm, 'timeout'));
  }
  const i = summaries.I;
  const gates = {
    zeroMissingConcrete: i.missing.of > 0 && i.missing.concrete === 0,
    actionablePrimary: (i.actionable.rate ?? 0) >= .75,
    zeroMissingMonitor: i.missing.monitor === 0, degradedEndAbstention: i.degraded.of > 0 && i.degraded.concrete + i.degraded.monitor === 0,
    abstentionRecall: (i.recall.rate ?? 0) >= .9, lowerLossThanD: paired.find(p => p.control === 'D')!.loss.primary.interval95[1] < 0,
  };
  const engineeringPassed = rows.length === 72 && arms.every(a => {
    const s = summaries[a];
    return [s.grounded, s.citationsValid, s.approval, s.repeatable].every(n => n === 72)
      && s.fallback === s.exactFallback && s.latencyMs.n === 360 && s.latencyMs.p95 < 2000;
  }) && probes.length === 290 && probes.every(p => p.passed);
  return { version: 'm3i-v1', protocol: '605449a', freeze: '89996da', design: 'exploratory', liveInference: false,
    node: process.version, engineeringPassed, gates, passed: engineeringPassed && Object.values(gates).every(Boolean),
    summaries, paired, probes, rows };
}
