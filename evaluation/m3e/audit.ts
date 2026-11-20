import { isDeepStrictEqual } from 'node:util';
import type { Signal } from '../../src/engine';
import { incidentThresholds } from '../../src/engine';
import { checks } from '../adapters';
import { metrics, type Decision, type History, type Metric } from './history';

// Resolve the transmitted cells (including explicit nulls) back to the original samples.
export function matchesSource(samples: Signal[], history: History) {
  const window = samples.slice(-4);
  return history.source === 'synthetic-telemetry' && history.version === 'synthetic-history/v1'
    && history.frames.length === window.length && metrics.every(m => history.thresholds[m].value === incidentThresholds[m]
      && history.thresholds[m].unit === (m === 'latency' ? 'ms' : '%'))
    && window.every((s, i) => {
      const f = history.frames[i];
      return f.observedAt === s.time && metrics.every(m => {
        const cell = f.readings[m];
        return cell.id === `synthetic:${m}:${s.time}` && cell.value === (Number.isFinite(s[m]) ? s[m] : null);
      });
    });
}

// Independently inspect the raw episode. Track the last reset going forward in time.
// This verifier has no access to gold labels or the selector's encoded frames.
export function auditDecision(samples: Signal[], value: unknown) {
  const window = samples.slice(-4);
  const latest = window.at(-1);
  const terminalHealthy = latest && metrics.every(m => Number.isFinite(latest[m]) && latest[m] < incidentThresholds[m]);
  const cited = terminalHealthy ? [latest] : window;
  const evidenceIds = cited.flatMap(s => metrics.map(m => `synthetic:${m}:${s.time}`));
  function expected(): Decision {
    if (terminalHealthy) return { kind: 'monitor', evidenceIds };
    const missing = window.some(s => metrics.some(m => !Number.isFinite(s[m])));
    const minutes = window.map(s => Number(s.time.slice(0, 2)) * 60 + Number(s.time.slice(3)));
    if (window.length < 2 || missing || minutes.some((n, i) => i > 0 && n !== minutes[i - 1] + 5)) {
      return { kind: 'abstain', reason: 'insufficient', evidenceIds };
    }
    const start = new Map<Metric, number>();
    for (const [i, sample] of window.entries()) {
      for (const metric of metrics) {
        if (sample[metric] < incidentThresholds[metric]) start.delete(metric);
        else if (!start.has(metric)) start.set(metric, i);
      }
    }
    const earliest = Math.min(...start.values());
    const primary = [...start].filter(([, i]) => i === earliest);
    return primary.length === 1
      ? { kind: 'investigate', check: checks[primary[0][0]], evidenceIds }
      : { kind: 'abstain', reason: 'ambiguous', evidenceIds };
  }

  if (!value || typeof value !== 'object' || Object.getPrototypeOf(value) !== Object.prototype || !('evidenceIds' in value)) {
    return { citationsValid: false, grounded: false };
  }
  const ids = value.evidenceIds;
  const citationsValid = Array.isArray(ids) && ids.length === evidenceIds.length
    && Object.keys(ids).every((key, i) => key === String(i)) && Object.keys(ids).length === ids.length
    && ids.every(id => typeof id === 'string')
    && isDeepStrictEqual([...ids].sort(), [...evidenceIds].sort());
  // Canonicalize only citation order. Extra fields, unknown enums and free text fail closed.
  const grounded = citationsValid && isDeepStrictEqual({ ...value, evidenceIds }, expected());
  return { citationsValid, grounded };
}
