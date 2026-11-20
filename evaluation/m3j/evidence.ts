import { incidentThresholds } from '../../src/engine';
import { metrics, type Metric } from '../m3e/history';
import { profiles, utc, type Input as FrozenInput, type Packet } from '../m3i/evidence';

export type Ledger = {
  source: string; epoch: string; previousEpoch: string | null; startedAt: string; effectiveAt: string;
  intervalSec: number; calibratedAt: string; offsetMs: number; calibrationErrorMs: number; driftPpm: number;
};
export type Input = Omit<FrozenInput, 'packets'> & {
  receiver: { trusted: boolean; uncertaintyMs: number };
  sources: Record<Metric, Ledger>;
  packets: (Packet & { epoch: string })[];
};
type Point = {
  id: string; packetId: string; source: string; epoch: string; metric: Metric; value: number | null;
  observedMs: number; arrivalMs: number; centerMs: number; errorMs: number; lowMs: number; highMs: number;
};
export type Status = 'fresh' | 'untrusted' | 'stale' | 'missing-slot' | 'missing-value';

function integer(n: unknown, min: number, max: number): n is number {
  return typeof n === 'number' && Number.isInteger(n) && n >= min && n <= max;
}
function epochId(v: unknown): v is string { return typeof v === 'string' && v.length > 0; }

function ledgerAt(input: Input, metric: Metric, t: number, r: number) {
  const l = input.sources?.[metric];
  const profile = profiles[metric];
  if (!l || l.source !== profile.source || !epochId(l.epoch) || (l.previousEpoch !== null &&
    (!epochId(l.previousEpoch) || l.previousEpoch === l.epoch))) return null;
  const start = utc(l.startedAt), effective = utc(l.effectiveAt), calibrated = utc(l.calibratedAt);
  if (start === null || effective === null || calibrated === null || start > calibrated || calibrated > t - r
    || t + r - calibrated > 86400000 || start > effective || effective > t - r
    || ![profile.intervalSec / 2, profile.intervalSec, profile.intervalSec * 2].includes(l.intervalSec) || !integer(l.offsetMs, -120000, 120000)
    || !integer(l.calibrationErrorMs, 0, 2000) || !integer(l.driftPpm, 0, 200)) return null;
  const step = l.intervalSec * 1000;
  const slotAt = (decision: number) => effective + Math.floor((decision - effective) / step) * step;
  const slot = slotAt(t - r);
  if (slot !== slotAt(t + r) || slot !== utc(input.slots?.[metric])) return null;
  return { epoch: l.epoch, previousEpoch: l.previousEpoch, source: l.source, start, effective, calibrated, slot,
    intervalSec: l.intervalSec, offsetMs: l.offsetMs, calibrationErrorMs: l.calibrationErrorMs, driftPpm: l.driftPpm };
}
type Control = NonNullable<ReturnType<typeof ledgerAt>>;

function segment(packets: Input['packets'], metric: Metric, control: Control, t: number, r: number, issues: Set<string>) {
  const seen = new Map<string, Point>();
  const instants = new Map<number, Point>();
  const skew = profiles[metric].skewSec * 1000;
  for (const p of packets) {
    const a = utc(p?.arrivedAt);
    if (a !== null && a - 2 * r > t) continue;
    if (!p || !metrics.includes(p.metric)) { issues.add('unknown-metric'); continue; }
    if (p.metric !== metric) continue;
    if (a === null || a + 2 * r > t) { issues.add('arrival-uncertain'); continue; }
    if (p.source !== control.source) { issues.add('source-mismatch'); continue; }
    if (control.previousEpoch !== null && p.epoch === control.previousEpoch) continue;
    if (p.epoch !== control.epoch) { issues.add('unknown-epoch'); continue; }
    const observed = utc(p.observedAt);
    if (observed === null || typeof p.id !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(p.id)
      || (p.value !== null && !Number.isFinite(p.value))) { issues.add('invalid-packet'); continue; }
    const center = observed - control.offsetMs;
    const error = control.calibrationErrorMs + Math.ceil(Math.abs(center - control.calibrated) * control.driftPpm / 1e6);
    const low = center - error, high = center + error;
    if (error > skew || low < control.start || high > a - r + skew) { issues.add('clock-bound'); continue; }
    const point = { id: JSON.stringify([p.source, p.epoch, p.id]), packetId: p.id, metric, source: p.source, epoch: p.epoch,
      observedMs: observed, arrivalMs: a, centerMs: center, errorMs: error, lowMs: low, highMs: high, value: p.value };
    const priorId = seen.get(p.id), priorTime = instants.get(center);
    if ((priorId && (priorId.centerMs !== center || priorId.value !== p.value)) || (priorTime && priorTime.value !== p.value)) {
      issues.add('conflicting-packet');
    }
    seen.set(p.id, point);
    if (!priorTime || a < priorTime.arrivalMs || (a === priorTime.arrivalMs && p.id < priorTime.packetId)) instants.set(center, point);
  }
  const ordered = [...instants.values()].filter(p => p.highMs >= control.effective).sort((a, b) => a.centerMs - b.centerMs);
  for (const [index, p] of ordered.entries()) {
    if (p.lowMs < control.effective) issues.add('cadence-boundary');
    if (index && ordered[index - 1].highMs >= p.lowMs) issues.add('order-uncertain');
  }
  // An invalid stream must never expose an order-dependent conflict winner or a usable history.
  return issues.size ? [] : ordered.slice(-4);
}

export function project(input: Input) {
  const decisionMs = utc(input.decisionAt), r = input.receiver?.uncertaintyMs;
  const receiverTrusted = input.receiver?.trusted === true && integer(r, 0, 2000) && decisionMs !== null;
  const streams = metrics.map(metric => {
    const issues = new Set<string>();
    const control = receiverTrusted ? ledgerAt(input, metric, decisionMs!, r) : null;
    if (!receiverTrusted) issues.add('receiver-untrusted');
    else if (!control) issues.add('invalid-ledger-or-slot');
    if (!Array.isArray(input.packets)) issues.add('invalid-packets');
    const history = !issues.size && control ? segment(input.packets, metric, control, decisionMs!, r, issues) : [];
    const latest = history.at(-1);
    const skewMs = profiles[metric].skewSec * 1000;
    const maxAgeMs = control ? (control.intervalSec + 30) * 1000 : null;
    const age = latest && decisionMs !== null ? { minMs: decisionMs - r - latest.highMs, maxMs: decisionMs + r - latest.lowMs } : null;
    const outside = control && latest && (latest.highMs < control.slot - skewMs || latest.lowMs > control.slot + skewMs);
    const contained = control && latest && latest.lowMs >= control.slot - skewMs && latest.highMs <= control.slot + skewMs;
    const missingSlot = issues.size || !control ? null : (!latest || outside) ? true : contained ? false : null;
    let status: Status = 'fresh';
    if (issues.size || !control) status = 'untrusted';
    else if (age && age.minMs > maxAgeMs!) status = 'stale';
    else if (age && age.maxMs > maxAgeMs!) status = 'untrusted';
    else if (missingSlot) status = 'missing-slot';
    else if (missingSlot === null) status = 'untrusted';
    else if (latest!.value === null) status = 'missing-value';
    return { metric, source: profiles[metric].source, threshold: incidentThresholds[metric], unit: metric === 'latency' ? 'ms' : '%',
      skewMs, control, age, maxAgeMs, missingSlot, status, issues: [...issues].sort(), history };
  });
  return { version: 'synthetic-clock-trust/v1' as const, provenance: 'synthetic-replay-ledger' as const, decisionMs,
    receiverTrusted, receiverUncertaintyMs: integer(r, 0, 2000) ? r : null, streams };
}
export type Evidence = ReturnType<typeof project>;
