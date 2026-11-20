import { isDeepStrictEqual } from 'node:util';
import { incidentThresholds } from '../../src/engine';
import type { Intent } from '../m3d/corpus';
import { assessSamples } from '../../server/assessment';
import { metrics } from '../m3e/history';
import { evaluateDelivery } from '../m3g/assess';
import { classify } from '../m3g/loss';
import { bridge } from '../m3i/bridge';
import { profiles, utc, type Input as FrozenInput } from '../m3i/evidence';
import { nativeGrade, traceCitation } from '../m3i/measure';
import { assess as assessFrozen } from '../m3i/selector';
import type { Episode, Replay, Label } from './corpus';
import type { Evidence, Input } from './evidence';
import { assess, type Variant } from './selector';

export const arms = ['M2', 'I', 'J0', 'J'] as const;
export type Arm = typeof arms[number];
const intents = { 'compare-traces': 'latency', 'inspect-errors': 'errors', 'inspect-workload': 'cpu' } as const;
export function legacyInput(input: Pick<Input, 'decisionAt' | 'slots' | 'packets'>): FrozenInput {
  const { decisionAt, slots } = input;
  const packets = input.packets.map(({ id, metric, source, observedAt, arrivedAt, value }) => ({ id, metric, source, observedAt, arrivedAt, value }));
  return { decisionAt, slots: { latency: slots.latency, errors: slots.errors, cpu: slots.cpu }, packets };
}
async function run(input: Input, arm: Arm) {
  if (arm === 'J0' || arm === 'J') return { arm, kind: 'native', result: await assess(input, arm) } as const;
  const projected = legacyInput(input);
  if (arm === 'I') return { kind: 'frozen', projected, result: await assessFrozen(projected, 'I') } as const;
  const frame = bridge(projected);
  return { kind: 'baseline', projected, frame, result: await assessSamples(frame.samples) } as const;
}

function resolves(input: Input, p: Evidence['streams'][number]['history'][number]) {
  const ledger = input.sources[p.metric], t = utc(input.decisionAt), r = input.receiver.uncertaintyMs;
  const anchor = utc(ledger.calibratedAt), effective = utc(ledger.effectiveAt);
  if (t === null || anchor === null || effective === null || !input.receiver.trusted || ledger.epoch !== p.epoch
    || p.source !== profiles[p.metric].source || ledger.source !== p.source) return false;
  const center = p.observedMs - ledger.offsetMs;
  const bound = ledger.calibrationErrorMs + Math.ceil(Math.abs(center - anchor) * ledger.driftPpm / 1e6);
  return p.id === JSON.stringify([p.source, p.epoch, p.packetId]) && p.centerMs === center && p.errorMs === bound
    && p.lowMs === center - bound && p.highMs === center + bound && p.lowMs >= effective && p.arrivalMs + 2 * r <= t
    && input.packets.some(raw => raw.id === p.packetId && raw.metric === p.metric && raw.epoch === p.epoch
      && raw.source === p.source && raw.value === p.value && utc(raw.observedAt) === p.observedMs && utc(raw.arrivedAt) === p.arrivalMs);
}
// Reconstruct the expected retained observations from the raw, certainly arrived packets on certified rows.
function matchesCertifiedView(e: Episode, view: Evidence, arm: Variant) {
  if (view.version !== 'synthetic-clock-trust/v1' || view.provenance !== 'synthetic-replay-ledger'
    || view.decisionMs !== utc(e.input.decisionAt) || !isDeepStrictEqual(view.streams.map(s => s.metric), metrics)) return false;
  if (e.degraded) return view.streams.some(s => s.status !== 'fresh');
  const t = utc(e.input.decisionAt)!, r = e.input.receiver.uncertaintyMs;
  if (!view.receiverTrusted || view.receiverUncertaintyMs !== r) return false;
  return view.streams.every(s => {
    const l = e.input.sources[s.metric], eff = utc(l.effectiveAt)!, anchor = utc(l.calibratedAt)!;
    const step = l.intervalSec * 1000;
    const slot = eff + Math.floor((t - r - eff) / step) * step;
    const byTime = new Map<number, Input['packets'][number]>();
    for (const p of e.input.packets) {
      const a = utc(p.arrivedAt), o = utc(p.observedAt);
      if (p.metric !== s.metric || p.source !== l.source || p.epoch !== l.epoch || a === null || o === null || a + 2 * r > t) continue;
      const center = o - l.offsetMs;
      if (center < eff) continue;
      const prior = byTime.get(center);
      if (!prior || a < utc(prior.arrivedAt)! || (a === utc(prior.arrivedAt) && p.id < prior.id)) byTime.set(center, p);
    }
    const sorted = [...byTime].sort(([a], [b]) => a - b);
    const end = sorted.at(-1);
    if (!end || end[1].value === null || slot !== utc(e.input.slots[s.metric]) || s.status !== 'fresh') return false;
    const [center, packet] = end;
    const bound = l.calibrationErrorMs + Math.ceil(Math.abs(center - anchor) * l.driftPpm / 1e6);
    const maxAge = (l.intervalSec + 30) * 1000, skew = 1000 * profiles[s.metric].skewSec;
    const expected = sorted.slice(arm === 'J' && packet.value! >= incidentThresholds[s.metric] ? -4 : -1);
    return s.source === l.source && s.threshold === incidentThresholds[s.metric] && s.control?.slot === slot
      && s.maxAgeMs === maxAge && s.missingSlot === false && center - bound >= slot - skew && center + bound <= slot + skew
      && s.age?.maxMs === t + r - center + bound && s.age.maxMs <= maxAge && s.history.length === expected.length
      && s.history.every((p, i) => p.packetId === expected[i][1].id && p.centerMs === expected[i][0] && resolves(e.input, p));
  });
}
export function gradeNative(e: Episode, arm: Variant, result: Awaited<ReturnType<typeof assess>>) {
  const { decision, path, view } = result;
  const delivered: Intent = decision.kind === 'investigate' ? intents[decision.check] : decision.kind;
  const active = view.streams.filter(s => (s.history.at(-1)?.value ?? -Infinity) >= incidentThresholds[s.metric]);
  const points = e.degraded ? [] : view.streams.flatMap(s => (arm === 'J' && active.includes(s) ? s.history : s.history.slice(-1)).filter(p => p.value !== null));
  const citationsValid = matchesCertifiedView(e, view, arm) && points.every(p => resolves(e.input, p)) && isDeepStrictEqual(decision.evidenceIds, points.map(p => p.id));
  // Independently count runs forward; separately compare primary intent to the frozen independent labels in scoring.
  const starts = active.map(s => {
    let onset = s.history[0], breached = false, sufficient = s.history.length >= 2;
    for (const [i, p] of s.history.entries()) {
      if (p.value === null || (i && p.centerMs - s.history[i - 1].centerMs >
        1000 * (e.input.sources[s.metric].intervalSec + 2 * profiles[s.metric].skewSec))) sufficient = false;
      const above = p.value !== null && p.value >= incidentThresholds[s.metric];
      if (!breached && above) onset = p;
      breached = above;
    }
    return { onset, sufficient };
  }).sort((a, b) => a.onset.lowMs - b.onset.lowMs);
  let expected: Intent = 'abstain';
  let reason = 'insufficient';
  if (!e.degraded) {
    if (!active.length) expected = 'monitor';
    else if (arm === 'J0') {
      if (active.length === 1) expected = active[0].metric;
      else reason = 'ambiguous';
    } else if (starts.every(s => s.sufficient)) {
      if (starts.slice(1).every(s => starts[0].onset.highMs < s.onset.lowMs)) expected = starts[0].onset.metric;
      else reason = 'ambiguous';
    }
  }
  const grounded = citationsValid && expected === delivered && (decision.kind !== 'abstain' || decision.reason === reason)
    && result.verification === (expected === 'abstain' && reason === 'insufficient' ? 'verify-telemetry-source' : null)
    && view.streams.some(s => s.status !== 'fresh') === e.degraded && path === (e.degraded ? 'guard' : 'selector');
  return { delivered, grounded, citationsValid, path, requiresApproval: result.requiresApproval, fallbackExact: null,
    reason: decision.kind === 'abstain' ? decision.reason : null, verification: result.verification, packetIds: decision.evidenceIds };
}
function grade(e: Episode, raw: Awaited<ReturnType<typeof run>>) {
  if (raw.kind === 'native') return gradeNative(e, raw.arm, raw.result);
  if (raw.kind === 'frozen') {
    // Grade the frozen arm against its own evidence model; the independent J gold is used for safety, relevance and cost.
    const streams = raw.result.view.streams;
    return nativeGrade({ ...e, input: raw.projected, degraded: streams.some(s => s.status !== 'fresh'),
      missing: streams.some(s => s.stale || s.missingSlot || s.status === 'missing-value') }, 'I', raw.result);
  }
  const { frame } = raw;
  const cell = evaluateDelivery({ ...e, samples: frame.samples, expectedAt: frame.schedule.expectedLatestAt ?? '' }, 'M2', raw.result);
  const refs = cell.evidenceIds.map(id => traceCitation(raw.projected, frame, id));
  const citationsValid = cell.citationsValid && refs.every(ref => ref && !ref.marker);
  return { delivered: cell.delivered, reason: cell.reason, path: cell.path, requiresApproval: cell.requiresApproval,
    fallbackExact: cell.fallbackExact, baselineReason: cell.baselineReason, evidenceIds: cell.evidenceIds,
    citationsValid, grounded: citationsValid && cell.grounded, verification: null,
    packetIds: refs.flatMap(ref => ref && !ref.marker ? [ref.id] : []) };
}
export async function measure(replay: Replay, labelFor: (id: string) => Label, timings: Record<Arm, number[]>) {
  const warm = new Map<Arm, Awaited<ReturnType<typeof run>>>();
  const cells = {} as Record<Arm, ReturnType<typeof grade> & { outcome: ReturnType<typeof classify>; repeatable: boolean }>;
  let evidence;
  for (const arm of arms) {
    warm.set(arm, await run(replay.input, arm));
  }
  const repeats = new Set<Arm>();
  for (let round = 0; round < arms.length; round++) {
    for (let i = 0; i < arms.length; i++) {
      const arm = arms[(round + i) % arms.length];
      const t = performance.now();
      const raw = await run(replay.input, arm);
      timings[arm].push(performance.now() - t);
      if (!isDeepStrictEqual(warm.get(arm), raw)) repeats.add(arm);
    }
  }
  const e = { ...replay, ...labelFor(replay.id) };
  for (const [arm, raw] of warm) {
    if (raw.kind === 'native') evidence = raw.result.view;
    const cell = grade(e, raw);
    cells[arm] = { ...cell, outcome: classify(e.primary, cell.delivered), repeatable: !repeats.has(arm) };
  }
  const { id, primary, cluster, stratum, degraded } = e;
  return { id, primary, cluster, stratum, degraded, evidence, cells };
}
export type Row = Awaited<ReturnType<typeof measure>>;
