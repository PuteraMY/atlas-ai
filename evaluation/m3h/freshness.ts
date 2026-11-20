import type { Signal } from '../../src/engine';
import { buildHistory, metrics, type History, type Metric } from '../m3e/history';

export type Schedule = {
  decisionAt: string | null;
  expectedLatestAt: string | null;
  intervalMinutes: number | null;
};
export type ScheduleInput = Partial<Schedule> | null | undefined;
export type Status = 'fresh-complete' | 'fresh-incomplete' | 'stale' | 'missing-latest' | 'unknown';
export type FreshnessEvidence = {
  version: 'synthetic-freshness/v1';
  provenance: { schedule: 'synthetic-replay'; observations: 'synthetic-telemetry'; clock: 'same-day-minute' };
  schedule: Schedule;
  clockSkewMinutes: 1;
  lastObservedAt: string | null;
  ageMinutes: number | null;
  latestMissing: boolean | null;
  missingLastObservedMetrics: Metric[] | null;
  status: Status;
  history: History;
};

export function minute(time: string | null) {
  if (typeof time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return null;
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
}

// The trusted replay schedule and actual arrivals are separate inputs. Never infer a slot from a reading.
export function freshness(samples: Signal[], schedule: ScheduleInput): FreshnessEvidence {
  const decisionAt = schedule?.decisionAt ?? null;
  const expectedLatestAt = schedule?.expectedLatestAt ?? null;
  const intervalMinutes = schedule?.intervalMinutes ?? null;
  const decision = minute(decisionAt);
  const slot = minute(expectedLatestAt);
  const result: FreshnessEvidence = {
    version: 'synthetic-freshness/v1',
    provenance: { schedule: 'synthetic-replay', observations: 'synthetic-telemetry', clock: 'same-day-minute' },
    schedule: { decisionAt, expectedLatestAt, intervalMinutes }, clockSkewMinutes: 1,
    status: 'unknown', lastObservedAt: null, ageMinutes: null, latestMissing: null,
    missingLastObservedMetrics: null, history: buildHistory([]),
  };
  // Invalid or unordered timestamps cannot generate trustworthy observation IDs.
  if (samples.length > 4 || samples.some((s, i) => minute(s.time) === null || (i > 0 && s.time <= samples[i - 1].time))) return result;
  result.history = buildHistory(samples);
  const last = samples.at(-1);
  const observed = minute(last?.time ?? null);
  result.lastObservedAt = last?.time ?? null;
  result.ageMinutes = decision !== null && observed !== null ? decision - observed : null;
  result.missingLastObservedMetrics = last ? metrics.filter(m => !Number.isFinite(last[m])) : null;
  if (decision === null || slot === null || intervalMinutes === null || ![4, 5, 6].includes(intervalMinutes)
      || decision < slot || decision - slot >= intervalMinutes) return result;
  if (observed !== null && (observed > slot + result.clockSkewMinutes || observed > decision + result.clockSkewMinutes)) return result;

  result.latestMissing = observed === null || observed < slot - result.clockSkewMinutes;
  if (result.ageMinutes !== null && result.ageMinutes > intervalMinutes + result.clockSkewMinutes) result.status = 'stale';
  else if (result.latestMissing) result.status = 'missing-latest';
  else result.status = result.missingLastObservedMetrics?.length ? 'fresh-incomplete' : 'fresh-complete';
  return result;
}
