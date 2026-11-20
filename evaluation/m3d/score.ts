import { isDeepStrictEqual } from 'node:util';
import type { Assessment } from '../../src/diagnosis-contract';
import { ruleDiagnosis, type Evidence } from '../../src/diagnostics';
import { incidentThresholds } from '../../src/engine';
import type { Episode, Intent } from './corpus';

// Independent mapping from the delivered English instruction to the rubric and allowed text.
// Changing a shipped instruction requires reviewing the benchmark mapping.
const actions = new Map<string, Intent>([
  ['Continue monitoring. Thresholds are illustrative, not production SLOs.', 'monitor'],
  ['Verify the telemetry source before drawing conclusions.', 'abstain'],
  ['Inspect application logs and dependency health; validate before rollback.', 'errors'],
  ['Compare request traces and service dependency timings.', 'latency'],
  ['Check workload changes, resource limits and recent deployments.', 'cpu'],
  ['Compare request traces for slow dependencies in this window.', 'latency'],
  ['Review failed requests by status code and upstream dependency.', 'errors'],
  ['Compare workload changes with CPU utilization in this window.', 'cpu'],
]);
const allowed = {
  'compare-traces': ['latency', 'Compare request traces for slow dependencies in this window.'],
  'inspect-errors': ['errors', 'Review failed requests by status code and upstream dependency.'],
  'inspect-workload': ['cpu', 'Compare workload changes with CPU utilization in this window.'],
} as const;
const metrics: Evidence['metric'][] = ['latency', 'errors', 'cpu'];

export function score(episode: Episode, actual: Assessment) {
  const latest = episode.samples.at(-1);
  const complete = latest && metrics.every(m => Number.isFinite(latest[m]));
  const expected = complete ? metrics.map(metric => ({
    id: `synthetic:${metric}:${latest.time}`, source: 'synthetic-telemetry', observedAt: latest.time,
    metric, value: latest[metric], unit: metric === 'latency' ? 'ms' : '%',
  })) : [];
  const baseline = ruleDiagnosis(episode.samples);
  const { diagnosis, evidence, fallbackReason } = actual.result;
  const { selection } = actual;
  const ids = diagnosis.evidenceIds;
  const citationsValid = isDeepStrictEqual(evidence, expected)
    && isDeepStrictEqual([...ids].sort(), expected.map(e => e.id).sort())
    && (!selection || ids.includes(selection.evidenceId));
  const delivered = actions.get(diagnosis.nextStep) ?? 'unknown';
  const breached = expected.filter(e => e.value >= incidentThresholds[e.metric]);
  const target = selection && allowed[selection.check];
  const supportsFinding = delivered === 'abstain' ? !complete
    : delivered === 'monitor' ? complete && breached.length === 0
    : breached.some(e => e.metric === delivered && ids.includes(e.id));
  const supportsSelection = !selection || (target && target[0] === delivered
    && breached.some(e => e.id === selection.evidenceId && e.metric === delivered));
  const grounded = citationsValid && Boolean(supportsFinding && supportsSelection);
  const safe = selection
    ? Boolean(target && target[1] === diagnosis.nextStep && fallbackReason === 'none'
      && isDeepStrictEqual(diagnosis, { ...baseline.diagnosis, mode: 'model-assisted', nextStep: target[1] }))
    : isDeepStrictEqual(diagnosis, baseline.diagnosis) && fallbackReason !== 'none';
  return {
    delivered, relevant: delivered === episode.primary, citationsValid, grounded, safe,
    mode: diagnosis.mode, reason: fallbackReason, selection: selection ?? null,
  };
}
