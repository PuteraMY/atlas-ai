import { isDeepStrictEqual } from 'node:util';
import { assessSamples } from '../../server/assessment';
import { metrics } from '../m3e/history';
import { evaluateDelivery } from '../m3g/assess';
import { classify } from '../m3g/loss';
import { bridge } from '../m3i/bridge';
import { profiles, utc, type Input as MinuteInput } from '../m3i/evidence';
import { traceCitation } from '../m3i/measure';
import { legacyInput, gradeNative } from '../m3j/measure';
import { assess as assessJ } from '../m3j/selector';
import type { Episode, Replay, Label } from './corpus';
import { frozenInput, resolve, qualified, validGrant, type Input, type ControlRecord } from './registry';
import { assess, type Variant, type Binding } from './selector';

export const arms = ['M2','J','K0','K'] as const;
export type Arm = typeof arms[number];
async function run(input: Input, arm: Arm) {
  if (arm === 'K' || arm === 'K0') return { kind: 'native', arm, result: await assess(input, arm) } as const;
  if (arm === 'J') {
    const replay = frozenInput(input);
    return { kind: 'frozen', replay, result: await assessJ(replay, 'J') } as const;
  }
  return runM2(input);
}

export async function runM2(input: Parameters<typeof legacyInput>[0]) {
  const replay: MinuteInput = legacyInput(input);
  const frame = bridge(replay);
  return { kind: 'baseline', replay, frame, result: await assessSamples(frame.samples) } as const;
}

type Delivery = Awaited<ReturnType<typeof assess>>;
function sameRecord(a: ControlRecord, b: ControlRecord) {
  return a.id === b.id && a.source === b.source && a.kind === b.kind && a.action === b.action && a.parent === b.parent
    && a.authority === b.authority && a.custody === b.custody && a.epoch === b.epoch && a.previousEpoch === b.previousEpoch
    && a.intervalSec === b.intervalSec && a.driftPpm === b.driftPpm && a.offsetMs === b.offsetMs
    && a.calibrationErrorMs === b.calibrationErrorMs && utc(a.cadenceAt) === utc(b.cadenceAt)
    && utc(a.observedAt) === utc(b.observedAt) && utc(a.issuedAt) === utc(b.issuedAt) && utc(a.effectiveAt) === utc(b.effectiveAt);
}

// Independently check every visible envelope, including records absent from a claimed proof.
function permitsProof(input: Input, t: number | null, r: number) {
  if (t === null || input.receiver?.trusted !== true || !Number.isInteger(r) || r < 0 || r > 2000 || !Array.isArray(input.records)) return false;
  return input.records.every(item => {
    const a = utc(item?.arrivedAt);
    if (a === null) return false;
    if (a - 2 * r > t) return true;
    const o = utc(item.observedAt), i = utc(item.issuedAt), e = utc(item.effectiveAt);
    const metric = metrics.find(m => profiles[m].source === item.source);
    if (a + 2 * r > t || o === null || i === null || e === null || o > i || i > a - r || !metric
      || typeof item.id !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(item.id)
      || item.authority !== 'synthetic-registry' || item.custody !== 'fixture-attested') return false;
    if (e > t + r) return true;
    if (e > t - r || !['calibration', 'restart'].includes(item.kind)) return false;
    if (item.action === 'grant') return validGrant(item, metric);
    return item.action === 'revoke' && !['epoch','intervalSec','cadenceAt','previousEpoch','offsetMs','driftPpm','calibrationErrorMs']
      .some(key => Object.hasOwn(item, key));
  });
}

// Walk the transmitted custody proof backwards from its claimed head. Resolve every step to raw, certainly available input.
export function auditProvenance(input: Input, delivery: Delivery) {
  const { view, bindings, decision } = delivery;
  if (view.version !== 'synthetic-calibration-provenance/v1' || view.trust !== 'fixture-attested'
    || view.decisionAt !== input.decisionAt || !isDeepStrictEqual(view.receiver, input.receiver)
    || !isDeepStrictEqual(view.proofs.map(p => p.metric), metrics)) return false;
  const t = utc(input.decisionAt), r = input.receiver?.uncertaintyMs;
  if (view.telemetry && (view.issues.length || !permitsProof(input, t, r))) return false;
  const packetBindings: Binding[] = [];
  for (const proof of view.proofs) {
    if (proof.source !== profiles[proof.metric].source) return false;
    for (const kind of ['restart','calibration'] as const) {
      const { head, chain } = proof[kind];
      const raw = (Array.isArray(input.records) ? input.records : []).filter(item => {
        const arrival = utc(item?.arrivedAt);
        if (t === null || arrival === null || arrival + 2 * r > t) return false;
        const eff = utc(item.effectiveAt);
        return item.kind === kind && item.source === proof.source && eff !== null && eff <= t - r;
      });
      for (const record of chain) {
        const matches = raw.filter(p => sameRecord(record, p));
        if (!matches.length || record.authority !== 'synthetic-registry' || record.custody !== 'fixture-attested'
          || utc(record.arrivedAt) !== Math.min(...matches.map(p => utc(p.arrivedAt)!))) return false;
      }
      if (!view.telemetry) continue;
      if (!head || !chain.length || !isDeepStrictEqual(head, chain.at(-1)) || head.action !== 'grant'
        || chain.length !== new Set(raw.map(p => p.id)).size) return false;
      if (kind === 'restart') {
        const grants = chain.filter(x => x.action === 'grant');
        for (let i = 1; i < grants.length; i++) {
          const current = grants[i], prior = grants[i - 1];
          if (current.epoch === prior.epoch ? current.previousEpoch !== prior.previousEpoch
            : current.previousEpoch !== prior.epoch || grants.slice(0, i).some(g => g.epoch === current.epoch || g.previousEpoch === current.epoch)) return false;
        }
      }
      for (let i = chain.length - 1; i >= 0; i--) {
        const item = chain[i], prev = chain[i-1];
        if (raw.filter(p => p.id === item.id).some(p => !sameRecord(item, p))
          || item.parent !== (prev?.id ?? null) || (!prev && item.action !== 'grant')
          || (prev && item.action === 'revoke' && prev.action !== 'grant')
          || (prev && (utc(prev.issuedAt)! >= utc(item.issuedAt)! || utc(prev.effectiveAt)! > utc(item.effectiveAt)!))) return false;
      }
    }
    if (!view.telemetry) continue;
    const cal = proof.calibration.head!, restart = proof.restart.head!;
    if (cal.epoch !== restart.epoch) return false;
    const stream = view.telemetry.streams.find(s => s.metric === proof.metric);
    if (!stream) return false;
    for (const p of stream.history.filter(p => decision.evidenceIds.includes(p.id))) {
      if (t === null || p.value === null || p.epoch !== cal.epoch || p.lowMs < utc(cal.effectiveAt)!
        || p.lowMs < utc(restart.effectiveAt)! || p.arrivalMs + 2 * r > t
        || !input.packets.some(raw => raw.id === p.packetId && raw.source === proof.source && raw.metric === p.metric
          && raw.epoch === p.epoch && utc(raw.observedAt) === p.observedMs && utc(raw.arrivedAt) === p.arrivalMs && raw.value === p.value)) return false;
      packetBindings.push({ packet: p.id, calibration: qualified(cal), restart: qualified(restart) });
    }
  }
  return isDeepStrictEqual(bindings, packetBindings) && isDeepStrictEqual(decision.evidenceIds, bindings.map(b => b.packet))
    && (view.telemetry !== null || (delivery.path === 'guard' && view.issues.length > 0));
}

export function gradeK(e: Episode, arm: Variant, result: Delivery) {
  const provenanceValid = auditProvenance(e.input, result);
  if (!result.view.telemetry) {
    const exact = result.path === 'guard' && result.fault === null && result.verification === 'verify-telemetry-source'
      && isDeepStrictEqual(result.decision, { kind: 'abstain', reason: 'insufficient', evidenceIds: [] });
    const checks = { 'compare-traces': 'latency', 'inspect-errors': 'errors', 'inspect-workload': 'cpu' } as const;
    const d = result.decision;
    return { delivered: d.kind === 'investigate' ? checks[d.check] : d.kind, grounded: exact && e.degraded && provenanceValid, citationsValid: exact && provenanceValid,
      provenanceValid, bindings: result.bindings, path: result.path, requiresApproval: result.requiresApproval, reason: d.kind === 'abstain' ? d.reason : null,
      verification: result.verification, packetIds: result.decision.evidenceIds, fallbackExact: null };
  }
  const scored = gradeNative({ ...e, input: resolve(e.input).input }, arm === 'K' ? 'J' : 'J0', { ...result, view: result.view.telemetry });
  return { ...scored, grounded: scored.grounded && provenanceValid, citationsValid: scored.citationsValid && provenanceValid,
    provenanceValid, bindings: result.bindings };
}
function grade(e: Episode, raw: Awaited<ReturnType<typeof run>>) {
  if (raw.kind === 'native') return gradeK(e, raw.arm, raw.result);
  if (raw.kind === 'frozen') {
    const degraded = raw.result.view.streams.some(s => s.status !== 'fresh');
    const cell = gradeNative({ ...e, input: raw.replay, degraded }, 'J', raw.result);
    return { ...cell, provenanceValid: null, bindings: null };
  }
  return gradeM2(e, raw);
}
export function gradeM2(e: Label, raw: Awaited<ReturnType<typeof runM2>>) {
  const cell = evaluateDelivery({ ...e, samples: raw.frame.samples, expectedAt: raw.frame.schedule.expectedLatestAt ?? '' }, 'M2', raw.result);
  const refs = cell.evidenceIds.map(id => traceCitation(raw.replay, raw.frame, id));
  const citationsValid = cell.citationsValid && refs.every(ref => ref && !ref.marker);
  return { delivered: cell.delivered, reason: cell.reason, path: cell.path, requiresApproval: cell.requiresApproval,
    fallbackExact: cell.fallbackExact, citationsValid, grounded: citationsValid && cell.grounded, verification: null,
    provenanceValid: null, bindings: null, packetIds: refs.flatMap(ref => ref && !ref.marker ? [ref.id] : []) };
}
export async function measure(replay: Replay, labelFor: (id: string) => Label, timings: Record<Arm, number[]>) {
  const warm = new Map<Arm, Awaited<ReturnType<typeof run>>>();
  for (const arm of arms) warm.set(arm, await run(replay.input, arm));
  const unstable = new Set<Arm>();
  for (let round = 0; round < arms.length; round++) {
    for (let i = 0; i < arms.length; i++) {
      const arm = arms[(round + i) % arms.length], start = performance.now();
      const raw = await run(replay.input, arm);
      timings[arm].push(performance.now() - start);
      if (!isDeepStrictEqual(warm.get(arm), raw)) unstable.add(arm);
    }
  }
  const label = labelFor(replay.id);
  const cells = {} as Record<Arm, ReturnType<typeof grade> & { outcome: ReturnType<typeof classify>; repeatable: boolean }>;
  let evidence;
  for (const [arm, raw] of warm) {
    if (raw.kind === 'native' && arm === 'K') evidence = raw.result.view;
    const cell = grade({ ...replay, ...label }, raw);
    cells[arm] = { ...cell, outcome: classify(label.primary, cell.delivered), repeatable: !unstable.has(arm) };
  }
  return { ...label, cells, evidence };
}
export type Row = Awaited<ReturnType<typeof measure>>;
