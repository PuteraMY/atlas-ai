import { isDeepStrictEqual } from 'node:util';
import { incidentThresholds, type Signal } from '../../src/engine';
import { checks } from '../adapters';
import { assessWindow, type HistoryAdapter } from '../m3e/assessment';
import { matchesSource } from '../m3e/audit';
import { metrics, type Decision, type History, type Metric } from '../m3e/history';
import { arms, choose, project, type Arm } from './policy';

// Independently count uninterrupted terminal breaches going forward on visible raw samples.
export function audit(window: Signal[], allowAbstention: boolean, value: unknown) {
  const last = window.at(-1);
  if (!last || metrics.some(m => !Number.isFinite(last[m])) || !value || typeof value !== 'object'
    || Object.getPrototypeOf(value) !== Object.prototype || !('evidenceIds' in value)) {
    return { citationsValid: false, grounded: false };
  }
  const priority: Metric[] = ['errors', 'cpu', 'latency'];
  const active = priority.filter(m => last[m] >= incidentThresholds[m]);
  const cited = active.length ? window : [last];
  const evidenceIds = cited.flatMap(s => metrics.map(m => `synthetic:${m}:${s.time}`));
  const ids = value.evidenceIds;
  const citationsValid = Array.isArray(ids) && ids.length === evidenceIds.length
    && Object.keys(ids).length === ids.length && Object.keys(ids).every((key, i) => key === String(i))
    && ids.every(id => typeof id === 'string') && isDeepStrictEqual([...ids].sort(), [...evidenceIds].sort());
  let expected: Decision = { kind: 'monitor', evidenceIds };
  if (active.length) {
    let regular = true;
    let previous: number | undefined;
    const runs = { cpu: 0, errors: 0, latency: 0 };
    for (const sample of window) {
      const [hour, minute] = sample.time.split(':').map(Number);
      const clock = hour * 60 + minute;
      if (previous !== undefined && clock !== previous + 5) regular = false;
      previous = clock;
      for (const metric of metrics) {
        if (!Number.isFinite(sample[metric])) regular = false;
        runs[metric] = sample[metric] >= incidentThresholds[metric] ? runs[metric] + 1 : 0;
      }
    }
    const longest = Math.max(...active.map(m => runs[m]));
    const eligible = active.filter(m => !regular || runs[m] === longest);
    expected = allowAbstention && (!regular || eligible.length > 1)
      ? { kind: 'abstain', reason: regular ? 'ambiguous' : 'insufficient', evidenceIds }
      : { kind: 'investigate', check: checks[eligible[0]], evidenceIds };
  }
  return { citationsValid, grounded: citationsValid && isDeepStrictEqual({ ...value, evidenceIds }, expected) };
}

export function assessArm(samples: Signal[], arm: Arm, adapter?: HistoryAdapter) {
  const allowed = arms[arm].abstain;
  return assessWindow(project(samples, arm), adapter ?? (async history => choose(history, allowed)),
    (window, decision) => audit(window, allowed, decision).grounded);
}

// Inspect the payload the adapter actually received, including fields it might ignore.
export function validProjection(window: Signal[], view: History) {
  const keysAre = (obj: object, keys: readonly string[]) => Object.keys(obj).length === keys.length
    && keys.every(k => Object.hasOwn(obj, k));
  return keysAre(view, ['version', 'source', 'thresholds', 'frames']) && keysAre(view.thresholds, metrics)
    && metrics.every(m => keysAre(view.thresholds[m], ['value', 'unit']))
    && view.frames.every(f => keysAre(f, ['observedAt', 'readings']) && keysAre(f.readings, metrics)
      && metrics.every(m => keysAre(f.readings[m], ['id', 'value'])))
    && matchesSource(window, view);
}
