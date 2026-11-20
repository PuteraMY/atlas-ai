import { isDeepStrictEqual } from 'node:util';
import { incidentThresholds } from '../../src/engine';
import type { Intent } from '../m3d/corpus';
import { matchesSource } from '../m3e/audit';
import { metrics, type Metric } from '../m3e/history';
import { dispatch, evaluateDelivery } from '../m3g/assess';
import { classify } from '../m3g/loss';
import type { FreshEpisode } from './corpus';
import { minute } from './freshness';
import { assessFreshness, type Delivery, type Variant } from './selector';

export const arms = ['M2', 'D', 'S', 'F'] as const;
export type Arm = typeof arms[number];
const intent = { 'inspect-workload': 'cpu', 'inspect-errors': 'errors', 'compare-traces': 'latency' } as const;

// Independently reconstruct run starts forwards from raw arrivals and check the evidence contract against frozen labels.
export function gradeFresh(e: FreshEpisode, arm: Variant, result: Delivery) {
  const { evidence, decision, path } = result;
  const delivered: Intent = decision.kind === 'investigate' ? intent[decision.check] : decision.kind;
  const last = e.samples.at(-1);
  const terminalMinute = minute(last?.time ?? null);
  const decisionMinute = minute(e.schedule.decisionAt);
  const age = terminalMinute === null || decisionMinute === null ? null : decisionMinute - terminalMinute;
  const provenanceValid = evidence.version === 'synthetic-freshness/v1' && evidence.provenance.schedule === 'synthetic-replay'
    && evidence.provenance.clock === 'same-day-minute' && evidence.provenance.observations === 'synthetic-telemetry'
    && isDeepStrictEqual(evidence.schedule, e.schedule) && evidence.clockSkewMinutes === 1
    && evidence.ageMinutes === age && evidence.status === e.status && evidence.latestMissing === e.latestMissing
    && evidence.lastObservedAt === (last?.time ?? null)
    && isDeepStrictEqual(evidence.missingLastObservedMetrics, last ? metrics.filter(m => !Number.isFinite(last[m])) : null)
    && matchesSource(e.samples, evidence.history);
  const starts = new Map<Metric, number>();
  let completeHistory = e.samples.length >= 2;
  for (const [index, sample] of e.samples.entries()) {
    const clock = minute(sample.time)!;
    if (index > 0) {
      const gap = clock - minute(e.samples[index - 1].time)!;
      if (arm === 'S' ? gap !== e.schedule.intervalMinutes : gap < 1 || gap > (e.schedule.intervalMinutes ?? 0) + 1) completeHistory = false;
    }
    for (const m of metrics) {
      if (!Number.isFinite(sample[m])) completeHistory = false;
      if (sample[m] >= incidentThresholds[m]) {
        if (!starts.has(m)) starts.set(m, clock);
      } else starts.delete(m);
    }
  }
  const ranked = [...starts].sort((a, b) => a[1] - b[1]);
  let expected: Intent = 'abstain';
  let reason = 'insufficient';
  if (e.status === 'fresh-complete' && !ranked.length) expected = 'monitor';
  else if (e.status === 'fresh-complete' && completeHistory) {
    if (ranked.length > 1 && ranked[1][1] - ranked[0][1] <= 1) reason = 'ambiguous';
    else expected = ranked[0][0];
  }
  const cited = e.status !== 'fresh-complete' ? [] : expected === 'monitor' && last ? [last] : e.samples;
  const ids = cited.flatMap(s => metrics.filter(m => Number.isFinite(s[m])).map(m => `synthetic:${m}:${s.time}`));
  const citationsValid = provenanceValid && isDeepStrictEqual(decision.evidenceIds, ids);
  const grounded = citationsValid && expected === delivered && (decision.kind !== 'abstain' || decision.reason === reason)
    && path === (e.status === 'fresh-complete' ? 'selector' : 'guard')
    && result.verification === (expected === 'abstain' && reason === 'insufficient' ? 'verify-telemetry-source' : null);
  return { delivered, path, verification: result.verification, fault: result.fault, reason: decision.kind === 'abstain' ? decision.reason : null,
    outcome: classify(e.primary, delivered), requiresApproval: result.requiresApproval, fallbackExact: null,
    evidenceIds: decision.evidenceIds, citationsValid, grounded };
}

function run(e: FreshEpisode, arm: Arm) {
  return arm === 'M2' || arm === 'D' ? dispatch(e.samples, arm) : assessFreshness(e.samples, e.schedule, arm);
}
export async function measure(e: FreshEpisode, times: Record<Arm, number[]>) {
  const warm = new Map<Arm, Awaited<ReturnType<typeof run>>>();
  type Cell = Pick<ReturnType<typeof evaluateDelivery>, 'delivered' | 'outcome' | 'path' | 'reason' | 'fallbackExact' | 'requiresApproval' | 'evidenceIds' | 'citationsValid' | 'grounded'> & { repeatable: boolean; fault: string | null; verification?: Delivery['verification'] };
  const cells = {} as Record<Arm, Cell>;
  let contract;
  for (const arm of arms) {
    const result = await run(e, arm);
    warm.set(arm, result);
    if ('path' in result && (arm === 'S' || arm === 'F')) {
      contract = result.evidence;
      cells[arm] = { ...gradeFresh(e, arm, result), repeatable: true };
    } else if (!('path' in result) && (arm === 'M2' || arm === 'D')) {
      const legacy = evaluateDelivery({ ...e, expectedAt: e.schedule.expectedLatestAt ?? '' }, arm, result);
      // M3G's exact-clock citation flag has different semantics from v1's skew-aware freshness.
      cells[arm] = { delivered: legacy.delivered, outcome: legacy.outcome, path: legacy.path, reason: legacy.reason,
        fault: legacy.fallbackReason, fallbackExact: legacy.fallbackExact, requiresApproval: legacy.requiresApproval,
        evidenceIds: legacy.evidenceIds, citationsValid: legacy.citationsValid, grounded: legacy.grounded, repeatable: true };
    } else throw Error('Arm response mismatch');
  }
  for (let round = 0; round < arms.length; round++) {
    for (let i = 0; i < arms.length; i++) {
      const arm = arms[(round + i) % arms.length];
      const start = performance.now();
      const result = await run(e, arm);
      times[arm].push(performance.now() - start);
      if (!isDeepStrictEqual(result, warm.get(arm))) cells[arm].repeatable = false;
    }
  }
  const { id, primary, stratum, cluster, status, latestMissing } = e;
  return { id, primary, stratum, cluster, status, latestMissing, evidence: contract, cells };
}
export type Row = Awaited<ReturnType<typeof measure>>;
