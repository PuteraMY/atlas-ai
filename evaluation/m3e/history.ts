import { checks } from '../adapters';
import { snapshot } from '../../src/diagnostics';
import { incidentThresholds, type Signal } from '../../src/engine';

export const metrics = ['latency', 'errors', 'cpu'] as const;
export type Metric = typeof metrics[number];
type Check = typeof checks[Metric];
type Cell = { id: string; value: number | null };
export type History = {
  version: 'synthetic-history/v1';
  source: 'synthetic-telemetry';
  thresholds: Record<Metric, { value: number; unit: 'ms' | '%' }>;
  frames: { observedAt: string; readings: Record<Metric, Cell> }[];
};
export type Decision = { evidenceIds: string[] } & (
  { kind: 'monitor' } | { kind: 'investigate'; check: Check } |
  { kind: 'abstain'; reason: 'ambiguous' | 'insufficient' }
);

export function buildHistory(samples: Signal[]): History {
  const frames = samples.slice(-4).map(sample => {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(sample.time)) throw new Error('Invalid synthetic replay clock');
    const readings = {} as Record<Metric, Cell>;
    for (const { id, metric, value } of snapshot([sample])) {
      readings[metric] = { id, value: Number.isFinite(value) ? value : null };
    }
    return { observedAt: sample.time, readings };
  });
  if (frames.some((f, i) => i > 0 && f.observedAt <= frames[i - 1].observedAt)) {
    throw new Error('Synthetic frames must have unique ascending clocks');
  }
  return {
    version: 'synthetic-history/v1', source: 'synthetic-telemetry',
    thresholds: {
      latency: { value: incidentThresholds.latency, unit: 'ms' },
      cpu: { value: incidentThresholds.cpu, unit: '%' },
      errors: { value: incidentThresholds.errors, unit: '%' },
    },
    frames,
  };
}

function minute(clock: string) {
  const [h, m] = clock.split(':').map(Number);
  return h * 60 + m;
}

export function historyDecision({ frames, thresholds }: History): Decision {
  const ids = (window: History['frames']) => window.flatMap(f => metrics.map(m => f.readings[m].id));
  const last = frames.at(-1);
  const evidenceIds = ids(frames);
  const insufficient = { kind: 'abstain', reason: 'insufficient', evidenceIds } as const;
  if (!last || metrics.some(m => last.readings[m].value === null)) return insufficient;
  const active = metrics.filter(m => last.readings[m].value! >= thresholds[m].value);
  if (!active.length) return { kind: 'monitor', evidenceIds: ids([last]) };
  if (frames.length < 2 || frames.some((f, i) => metrics.some(m => f.readings[m].value === null)
    || (i > 0 && minute(f.observedAt) - minute(frames[i - 1].observedAt) !== 5))) return insufficient;

  const starts = active.map(metric => {
    let index = frames.length - 1;
    while (index > 0 && frames[index - 1].readings[metric].value! >= thresholds[metric].value) index--;
    return { metric, index };
  }).sort((a, b) => a.index - b.index);
  if (starts.length > 1 && starts[0].index === starts[1].index) {
    return { kind: 'abstain', reason: 'ambiguous', evidenceIds };
  }
  return { kind: 'investigate', check: checks[starts[0].metric], evidenceIds };
}
