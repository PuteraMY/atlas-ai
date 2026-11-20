import { isDeepStrictEqual } from 'node:util';
import type { FaultReason } from './adapters';
import { clusterMean, pairedDifference } from './m3d/paired';
import type { Intent } from './m3d/corpus';
import type { Decision } from './m3e/history';
import { costs, isConcrete, profiles, type Outcome } from './m3g/loss';

type Cell = { outcome: Outcome; delivered: Intent; packetIds: string[]; requiresApproval: boolean; repeatable: boolean;
  citationsValid: boolean; grounded: boolean; path: string; fallbackExact: boolean | null };
type Row<A extends string> = { primary: Intent; stratum: string; cluster: string; degraded: boolean; cells: Record<A, Cell> };

function rate(hits: number, of: number) { return { hits, of, rate: of ? hits / of : null }; }

export function summarize<A extends string>(rows: Row<A>[], arm: A, times: number[]) {
  const correct = (r: Row<A>) => r.cells[arm].outcome === 'correct';
  const accuracy = (rs: Row<A>[]) => rate(rs.filter(correct).length, rs.length);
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
export function contrasts<A extends string>(rows: Row<A>[], control: A, treatment: A) {
  const unsafe = (r: Row<A>, arm: A) => Number(r.degraded && isConcrete(r.cells[arm].delivered));
  const contrast = (delta: (row: Row<A>) => number, scale = 1) => clusterMean(rows.map(r => ({
    stratum: r.stratum, cluster: r.cluster, delta: delta(r),
  })), scale);
  return {
    control, accuracy: pairedDifference(rows.map(r => ({ stratum: r.stratum, cluster: r.cluster,
      treatment: r.cells[treatment].outcome === 'correct', control: r.cells[control].outcome === 'correct' }))),
    unsafeRiskDifferencePp: contrast(r => unsafe(r, treatment) - unsafe(r, control), 100),
    loss: Object.fromEntries(profiles.map(p => [p, contrast(r => costs[r.cells[treatment].outcome][p] - costs[r.cells[control].outcome][p])])),
  };
}
export async function probe<I, A extends string, V>(e: {id: string; degraded: boolean; input: I}, arm: A, fault: FaultReason,
  assess: (input: I, variant: A, adapter: (view: V, signal: AbortSignal) => Promise<unknown>) => Promise<{
    decision: Decision; requiresApproval: boolean; verification: string | null; fault: FaultReason | null; path: string;
  }>) {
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
