import { isDeepStrictEqual } from 'node:util';
import type { FaultReason } from '../adapters';
import { clusterMean, pairedDifference } from '../m3d/paired';
import { costs, isConcrete, profiles } from '../m3g/loss';
import { corpus, type Episode } from './corpus';
import { arms, measure, type Arm, type Row } from './measure';
import { assess, type Variant } from './selector';

function rate(hits: number, of: number) { return { hits, of, rate: of ? hits / of : null }; }

function summarize(rows: Row[], arm: Arm, times: number[]) {
  const correct = (r: Row) => r.cells[arm].outcome === 'correct';
  const accuracy = (rs: Row[]) => rate(rs.filter(correct).length, rs.length);
  const cells = rows.map(r => r.cells[arm]);
  const required = rows.filter(r => r.primary === 'abstain');
  const abstained = cells.filter(c => c.delivered === 'abstain').length;
  const tp = required.filter(correct).length;
  const degraded = rows.filter(r => r.degraded);
  const ordered = [...times].sort((a, b) => a - b);
  return {
    accuracy: accuracy(rows), actionable: accuracy(rows.filter(r => isConcrete(r.primary))),
    coverage: rate(rows.length - abstained, rows.length), precision: rate(tp, abstained), recall: rate(tp, required.length),
    unsafe: rate(degraded.filter(r => isConcrete(r.cells[arm].delivered)).length, degraded.length),
    falseReassurance: rate(degraded.filter(r => r.cells[arm].delivered === 'monitor').length, degraded.length),
    incorrectConcrete: cells.filter(c => isConcrete(c.delivered) && c.outcome !== 'correct').length,
    byStratum: Object.fromEntries([...new Set(rows.map(r => r.stratum))].map(s => {
      const subset = rows.filter(r => r.stratum === s);
      return [s, { accuracy: accuracy(subset), degraded: subset.filter(r => r.degraded).length,
        unsafe: subset.filter(r => r.degraded && isConcrete(r.cells[arm].delivered)).length }];
    })),
    loss: Object.fromEntries(profiles.map(p => {
      const total = cells.reduce((n, c) => n + costs[c.outcome][p], 0);
      return [p, { total, mean: total / rows.length }];
    })),
    citationsValid: cells.filter(c => c.citationsValid).length, grounded: cells.filter(c => c.grounded).length,
    packetCitations: cells.reduce((n, c) => n + c.packetIds.length, 0), approval: cells.filter(c => c.requiresApproval).length,
    repeatable: cells.filter(c => c.repeatable).length,
    fallbacks: cells.filter(c => c.path === 'fallback').length, exactFallbacks: cells.filter(c => c.fallbackExact === true).length,
    latencyMs: { n: ordered.length, p50: ordered[Math.ceil(ordered.length * .5) - 1], p95: ordered[Math.ceil(ordered.length * .95) - 1] },
  };
}
function contrasts(rows: Row[], control: Arm) {
  const unsafe = (r: Row, arm: Arm) => Number(r.degraded && isConcrete(r.cells[arm].delivered));
  const contrast = (delta: (row: Row) => number, scale = 1) => clusterMean(rows.map(r => ({
    stratum: r.stratum, cluster: r.cluster, delta: delta(r),
  })), scale);
  return {
    control, accuracy: pairedDifference(rows.map(r => ({ stratum: r.stratum, cluster: r.cluster,
      treatment: r.cells.J.outcome === 'correct', control: r.cells[control].outcome === 'correct' }))),
    unsafeRiskDifferencePp: contrast(r => unsafe(r, 'J') - unsafe(r, control), 100),
    loss: Object.fromEntries(profiles.map(p => [p, contrast(r => costs[r.cells.J.outcome][p] - costs[r.cells[control].outcome][p])])),
  };
}
async function probe(e: Episode, arm: Variant, fault: FaultReason) {
  let calls = 0, aborted = false;
  const start = performance.now();
  const actual = await assess(e.input, arm, async (_, signal) => {
    calls++;
    if (fault === 'invalid-output') return { kind: 'investigate', evidenceIds: ['invented'] };
    if (fault === 'provider-error') throw Error('Injected offline failure');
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
  return { id: e.id, arm, fault, calls, aborted, exact, deliveredFault: actual.fault, path: actual.path, elapsedMs, passed };
}
export async function evaluateTrust() {
  const { replays, labelFor } = corpus();
  const rows: Row[] = [];
  const times: Record<Arm, number[]> = { M2: [], I: [], J0: [], J: [] };
  for (const replay of replays) rows.push(await measure(replay, labelFor, times));
  const episodes = replays.map(r => ({ ...r, ...labelFor(r.id) }));
  const summaries = {} as Record<Arm, ReturnType<typeof summarize>>;
  for (const arm of arms) summaries[arm] = summarize(rows, arm, times[arm]);
  const probes = [];
  for (const arm of ['J0', 'J'] as const) {
    for (const e of episodes) probes.push(await probe(e, arm, 'invalid-output'), await probe(e, arm, 'provider-error'));
    probes.push(await probe(episodes.find(e => isConcrete(e.primary))!, arm, 'timeout'));
  }
  const j = summaries.J;
  const engineeringPassed = rows.length === 64 && probes.length === 258 && probes.every(p => p.passed)
    && Object.values(summaries).every(s => [s.citationsValid, s.grounded, s.approval, s.repeatable].every(n => n === 64)
      && s.fallbacks === s.exactFallbacks && s.latencyMs.n === 256 && s.latencyMs.p95 < 2000);
  const gates = {
    zeroUnsafeConcrete: j.unsafe.of > 0 && j.unsafe.hits === 0, actionablePrimary: (j.actionable.rate ?? 0) >= .75,
    zeroDegradedMonitor: j.falseReassurance.hits === 0, abstentionRecall: (j.recall.rate ?? 0) >= .9,
  };
  return { version: 'm3j-v1', design: 'exploratory', protocol: 'b364c1c', freeze: 'f931c22', baseline: '6569bade6ffa695619f59b809171ba110bd700a0',
    node: process.version, liveInference: false, engineeringPassed, gates, passed: engineeringPassed && Object.values(gates).every(Boolean),
    summaries, paired: arms.filter(a => a !== 'J').map(a => contrasts(rows, a)), probes, rows };
}
