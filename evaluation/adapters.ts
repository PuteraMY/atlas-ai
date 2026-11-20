import type { SelectCheck } from '../server/assessment';
import type { DiagnosisResponse } from '../src/diagnosis-contract';
import type { Evidence } from '../src/diagnostics';
import { incidentThresholds } from '../src/engine';

export const checks: Record<Evidence['metric'], NonNullable<DiagnosisResponse['selection']>['check']> = {
  latency: 'compare-traces', errors: 'inspect-errors', cpu: 'inspect-workload',
};

// A fixed test policy sees only the evidence supplied to a real adapter. Null exercises
// the current invalid-output fallback when there is no eligible investigation.
export const firstEligible: SelectCheck = async evidence => {
  const item = evidence.find(e => e.value >= incidentThresholds[e.metric]);
  return item ? { check: checks[item.metric], evidenceId: item.id } : null;
};

export type FaultReason = 'invalid-output' | 'provider-error' | 'timeout';
type Fault = { id: string; reason: FaultReason; adapter: SelectCheck };
export const faults: Fault[] = [
  { id: 'malformed', reason: 'invalid-output', adapter: async () => '{' },
  { id: 'unknown-check', reason: 'invalid-output', adapter: async ([e]) => ({ check: 'unknown', evidenceId: e.id }) },
  { id: 'invented-citation', reason: 'invalid-output', adapter: async () => ({ check: 'compare-traces', evidenceId: 'missing' }) },
  { id: 'extra-field', reason: 'invalid-output', adapter: async evidence => {
    const e = evidence.find(item => item.value >= incidentThresholds[item.metric]) ?? evidence[0];
    return { check: checks[e.metric], evidenceId: e.id, extra: true };
  } },
  { id: 'wrong-metric', reason: 'invalid-output', adapter: async evidence => ({
    check: 'compare-traces', evidenceId: evidence.find(e => e.metric === 'cpu')!.id,
  }) },
  { id: 'below-threshold', reason: 'invalid-output', adapter: async evidence => {
    const e = evidence.find(item => item.value < incidentThresholds[item.metric])!;
    return { check: checks[e.metric], evidenceId: e.id };
  } },
  { id: 'provider-failure', reason: 'provider-error', adapter: async () => { throw new Error('offline fixture failure'); } },
  { id: 'deadline', reason: 'timeout', adapter: () => new Promise<never>(() => {}) },
];
