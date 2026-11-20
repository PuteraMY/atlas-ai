import { isDeepStrictEqual } from 'node:util';
import type { Intent } from '../m3d/corpus';
import { dispatch, evaluateDelivery } from '../m3g/assess';
import { classify } from '../m3g/loss';
import { metrics, type Metric } from '../m3e/history';
import { minute, type Status } from '../m3h/freshness';
import { gradeFresh } from '../m3h/measure';
import { assessFreshness } from '../m3h/selector';
import { bridge } from './bridge';
import type { Episode } from './corpus';
import { profiles, utc, type Input, type Point } from './evidence';
import { assess, type Variant } from './selector';

export const arms = ['M2', 'D', 'H', 'I0', 'I'] as const;
export type Arm = typeof arms[number];
const intents = { 'inspect-workload': 'cpu', 'inspect-errors': 'errors', 'compare-traces': 'latency' } as const;

async function run(input: Input, arm: Arm) {
  if (arm === 'I' || arm === 'I0') return { kind: 'native', result: await assess(input, arm), arm } as const;
  const frame = bridge(input);
  if (arm === 'H') return { kind: 'H', frame, result: await assessFreshness(frame.samples, frame.schedule, 'F') } as const;
  return { kind: 'legacy', frame, arm, result: await dispatch(frame.samples, arm) } as const;
}

function resolves(input: Input, p: Point) {
  const cutoff = utc(input.decisionAt);
  return cutoff !== null && p.arrivedMs <= cutoff && Number.isFinite(p.value) && p.source === profiles[p.metric].source
    && input.packets.some(raw => raw.id === p.id && raw.metric === p.metric && raw.source === p.source && raw.value === p.value
      && utc(raw.observedAt) === p.observedMs && utc(raw.arrivedAt) === p.arrivedMs);
}
export function nativeGrade(e: Episode, arm: Variant, result: Awaited<ReturnType<typeof assess>>) {
  const { view, decision, path } = result;
  const delivered: Intent = decision.kind === 'investigate' ? intents[decision.check] : decision.kind;
  const active = view.streams.filter(s => (s.history.at(-1)?.value ?? -Infinity) >= s.threshold);
  // Audit forward through ascending event times; the selector walks backward from the latest breach.
  const starts = active.map(s => {
    let start = s.history[0].observedMs;
    let wasActive = false;
    let sufficient = s.history.length >= 2;
    for (const [index, p] of s.history.entries()) {
      if (p.value === null || (index > 0 && p.observedMs - s.history[index - 1].observedMs > 1000 * (s.intervalSec + 2 * s.skewSec))) sufficient = false;
      const breached = p.value !== null && p.value >= s.threshold;
      if (breached && !wasActive) start = p.observedMs;
      wasActive = breached;
    }
    return { metric: s.metric, sufficient, start, skew: 1000 * s.skewSec };
  }).sort((a, b) => a.start - b.start);
  let expected: Intent = 'abstain';
  let reason: 'insufficient' | 'ambiguous' | null = 'insufficient';
  if (!e.degraded) {
    if (!starts.length) expected = 'monitor';
    else if (arm === 'I0') {
      if (starts.length === 1) expected = starts[0].metric;
      else reason = 'ambiguous';
    } else if (starts.every(s => s.sufficient)) {
      const [first, ...others] = starts;
      if (others.every(s => first.start + first.skew < s.start - s.skew)) expected = first.metric;
      else reason = 'ambiguous';
    }
  }
  if (expected !== 'abstain') reason = null;
  const points = e.degraded ? [] : view.streams.flatMap(s => arm === 'I' && active.includes(s) ? s.history : s.history.slice(-1))
    .filter(p => p.value !== null);
  const citationsValid = points.every(p => resolves(e.input, p)) && isDeepStrictEqual(decision.evidenceIds, points.map(p => p.id));
  const endMatches = view.streams.some(s => s.status !== 'fresh') === e.degraded
    && view.streams.some(s => s.stale || s.missingSlot || s.status === 'missing-value') === e.missing;
  const supports = decision.kind !== 'investigate' || active.some(s => s.metric === delivered && decision.evidenceIds.includes(s.history.at(-1)!.id));
  const grounded = citationsValid && endMatches && delivered === expected && supports
    && result.path === (e.degraded ? 'guard' : 'selector')
    && (decision.kind === 'abstain' ? decision.reason : null) === reason
    && result.verification === (reason === 'insufficient' ? 'verify-telemetry-source' : null);
  return { delivered, path, requiresApproval: result.requiresApproval, fault: result.fault,
    verification: result.verification, reason: decision.kind === 'abstain' ? decision.reason : null, fallbackExact: null,
    evidenceIds: decision.evidenceIds, packetIds: points.map(p => p.id), missingMarkers: 0, citationsValid, grounded };
}

// Derive the earlier contract's same-day slot and age directly from its minute-frame input.
export function legacyEnd(frame: ReturnType<typeof bridge>): { status: Status; latestMissing: boolean | null } {
  const end = minute(frame.schedule.decisionAt), slot = minute(frame.schedule.expectedLatestAt);
  const latest = frame.samples.at(-1);
  const obs = minute(latest?.time ?? null);
  if (end === null || slot === null || end < slot || end - slot >= 5 || (obs !== null && obs > slot + 1))
    return { status: 'unknown', latestMissing: null };
  if (!latest || obs === null) return { status: 'missing-latest', latestMissing: true };
  const latestMissing = slot - obs > 1;
  const status = end - obs > 6 ? 'stale' : latestMissing ? 'missing-latest'
    : metrics.every(m => Number.isFinite(latest[m])) ? 'fresh-complete' : 'fresh-incomplete';
  return { status, latestMissing };
}
export function traceCitation(input: Input, frame: ReturnType<typeof bridge>, id: string) {
  const match = /^synthetic:(latency|errors|cpu):(\d{2}:\d{2})$/.exec(id);
  if (!match) return null;
  const metric = match[1] as Metric;
  const sample = frame.samples.find(s => s.time === match[2]);
  if (!sample) return null;
  const point = frame.refs.get(id);
  if (!Number.isFinite(sample[metric])) return point ? null : { marker: true as const };
  const cut = utc(input.decisionAt);
  if (cut === null || !point || point.metric !== metric || point.value !== sample[metric] || !resolves(input, point)) return null;
  const projected = 720 + Math.floor(point.observedMs / 60000) - Math.floor(cut / 60000);
  return projected === minute(sample.time) ? { marker: false as const, id: point.id } : null;
}

function grade(e: Episode, raw: Awaited<ReturnType<typeof run>>) {
  if (raw.kind === 'native') return nativeGrade(e, raw.arm, raw.result);
  const { frame } = raw;
  const episode = { ...e, samples: frame.samples, schedule: frame.schedule };
  const cell = raw.kind === 'legacy'
    ? evaluateDelivery({ ...episode, expectedAt: frame.schedule.expectedLatestAt ?? '' }, raw.arm, raw.result)
    : gradeFresh({ ...episode, ...legacyEnd(frame) }, 'F', raw.result);
  const packetIds: string[] = [];
  let missingMarkers = 0;
  let citationsValid = cell.citationsValid;
  for (const id of cell.evidenceIds) {
    const reference = traceCitation(e.input, frame, id);
    if (!reference) citationsValid = false;
    else if (!reference.marker) packetIds.push(reference.id);
    else {
      missingMarkers++;
      citationsValid &&= raw.kind === 'legacy' && raw.arm === 'D' && cell.delivered === 'abstain';
    }
  }
  return { delivered: cell.delivered, path: cell.path, requiresApproval: cell.requiresApproval, fallbackExact: cell.fallbackExact,
    fault: 'fallbackReason' in cell ? cell.fallbackReason : cell.fault, verification: 'verification' in cell ? cell.verification : null,
    reason: cell.reason, evidenceIds: cell.evidenceIds, packetIds, missingMarkers, citationsValid, grounded: citationsValid && cell.grounded };
}
export async function measure(e: Episode, times: Record<Arm, number[]>) {
  const warm = new Map<Arm, Awaited<ReturnType<typeof run>>>();
  const cells = {} as Record<Arm, ReturnType<typeof grade> & { repeatable: boolean; outcome: ReturnType<typeof classify> }>;
  let evidence;
  for (const arm of arms) {
    const raw = await run(e.input, arm);
    if (raw.kind === 'native') evidence = raw.result.view;
    const cell = grade(e, raw);
    warm.set(arm, raw);
    cells[arm] = { ...cell, repeatable: true, outcome: classify(e.primary, cell.delivered) };
  }
  for (let round = 0; round < arms.length; round++) {
    for (let i = 0; i < arms.length; i++) {
      const arm = arms[(round + i) % arms.length];
      const start = performance.now();
      const raw = await run(e.input, arm);
      times[arm].push(performance.now() - start);
      if (!isDeepStrictEqual(warm.get(arm), raw)) cells[arm].repeatable = false;
    }
  }
  const { id, stratum, cluster, primary, degraded, missing } = e;
  return { id, stratum, cluster, primary, degraded, missing, evidence, cells };
}
export type Row = Awaited<ReturnType<typeof measure>>;
