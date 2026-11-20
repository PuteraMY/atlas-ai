import { incidentThresholds } from '../../src/engine';
import { metrics, type Metric } from '../m3e/history';

export const profiles = {
  latency: { source: 'edge', intervalSec: 120, maxAgeSec: 150, skewSec: 10 },
  errors: { source: 'gateway', intervalSec: 180, maxAgeSec: 210, skewSec: 10 },
  cpu: { source: 'host', intervalSec: 300, maxAgeSec: 330, skewSec: 15 },
} as const;
export type Packet = { id: string; source: string; metric: Metric; observedAt: string; arrivedAt: string; value: number | null };
export type Input = { decisionAt: string; slots: Record<Metric, string>; packets: Packet[] };
export type Point = { id: string; metric: Metric; source: string; observedMs: number; arrivedMs: number; value: number | null };
export type Status = 'fresh' | 'stale' | 'missing-slot' | 'missing-value' | 'untrusted';

export function utc(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const match = /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(Z|[+-](?:0\d|1[0-4]):[0-5]\d)$/.exec(value);
  if (!match || match[2] === '-00:00' || /^[+-]14:(?!00)/.test(match[2])) return null;
  const day = Date.parse(match[1] + 'T00:00:00Z');
  if (!Number.isFinite(day) || new Date(day).toISOString().slice(0, 10) !== match[1]) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) ? time : null;
}

function compare(a: Point, b: Point) {
  return a.observedMs - b.observedMs || a.arrivedMs - b.arrivedMs || (a.id < b.id ? -1 : Number(a.id > b.id));
}

// Keep only received observations. Detect contradictions before choosing the representative of an instant.
export function receive(input: Input) {
  const decisionMs = utc(input.decisionAt);
  const invalid = new Set<Metric>();
  const accepted: Point[] = [];
  const byId = new Map<string, Point>();
  const conflicts = new Set<string>();
  if (decisionMs === null || !Array.isArray(input.packets)) {
    return { decisionMs, invalid: new Set(metrics), points: [] as Point[] };
  }
  for (const packet of input.packets) {
    const arrival = utc(packet?.arrivedAt);
    if (arrival !== null && arrival > decisionMs) continue;
    if (!packet || !metrics.includes(packet.metric)) {
      metrics.forEach(m => invalid.add(m));
      continue;
    }
    const { metric, source, id, value } = packet;
    const profile = profiles[metric];
    const observed = utc(packet.observedAt);
    if (arrival === null || observed === null || observed > arrival + profile.skewSec * 1000
      || source !== profile.source || typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(id)
      || (value !== null && !Number.isFinite(value))) {
      invalid.add(metric);
      continue;
    }
    const point = { metric, source, id, value, observedMs: observed, arrivedMs: arrival };
    const prior = byId.get(id);
    if (prior && (prior.metric !== metric || prior.observedMs !== observed || prior.value !== value)) {
      invalid.add(prior.metric);
      invalid.add(metric);
      conflicts.add(id);
    }
    byId.set(id, point);
    accepted.push(point);
  }
  const points: Point[] = [];
  for (const metric of metrics) {
    const series = accepted.filter(p => p.metric === metric).sort(compare);
    for (let i = 0; i < series.length;) {
      const first = series[i++];
      let conflict = conflicts.has(first.id);
      while (i < series.length && series[i].observedMs === first.observedMs) {
        const next = series[i++];
        if (next.value !== first.value || conflicts.has(next.id)) conflict = true;
      }
      if (conflict) invalid.add(metric);
      points.push(conflict ? { ...first, value: null } : first);
    }
  }
  return { decisionMs, invalid, points };
}

export function evidence(input: Input) {
  const { decisionMs, invalid, points } = receive(input);
  const streams = metrics.map(metric => {
    const profile = profiles[metric];
    const slotMs = utc(input.slots?.[metric]);
    const history = points.filter(p => p.metric === metric).slice(-4);
    const latest = history.at(-1);
    const ageSec = latest && decisionMs !== null ? (decisionMs - latest.observedMs) / 1000 : null;
    const trusted = decisionMs !== null && slotMs !== null && slotMs <= decisionMs
      && decisionMs - slotMs < profile.intervalSec * 1000 && !invalid.has(metric)
      && (!latest || latest.observedMs <= slotMs + profile.skewSec * 1000);
    const missingSlot = trusted ? !latest || latest.observedMs < slotMs! - profile.skewSec * 1000 : null;
    const stale = ageSec === null || !trusted ? null : ageSec > profile.maxAgeSec;
    let status: Status = 'fresh';
    if (!trusted) status = 'untrusted';
    else if (stale) status = 'stale';
    else if (missingSlot) status = 'missing-slot';
    else if (latest?.value === null) status = 'missing-value';
    return { metric, ...profile, threshold: incidentThresholds[metric], unit: metric === 'latency' ? 'ms' : '%',
      slotMs, lastObservedMs: latest?.observedMs ?? null, lastArrivalMs: latest?.arrivedMs ?? null,
      ageSec, missingSlot, stale, status, history };
  });
  return { version: 'synthetic-source-freshness/v1' as const, scheduleSource: 'synthetic-replay' as const,
    timeBasis: 'UTC epoch milliseconds' as const, decisionMs, streams };
}
export type Evidence = ReturnType<typeof evidence>;
