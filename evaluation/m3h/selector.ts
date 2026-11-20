import { isDeepStrictEqual } from 'node:util';
import type { Signal } from '../../src/engine';
import { checks } from '../adapters';
import { assessWindow } from '../m3e/assessment';
import { metrics, type Decision } from '../m3e/history';
import { freshness, minute, type FreshnessEvidence, type ScheduleInput } from './freshness';

export type Variant = 'S' | 'F';
export type Adapter = (input: FreshnessEvidence, signal: AbortSignal) => Promise<unknown>;
type Fault = 'invalid-output' | 'timeout' | 'provider-error';
export type Delivery = {
  path: 'guard' | 'selector' | 'fallback';
  fault: Fault | null;
  verification: 'verify-telemetry-source' | null;
  requiresApproval: true;
  decision: Decision;
  evidence: FreshnessEvidence;
};

function ids(frames: FreshnessEvidence['history']['frames']) {
  return frames.flatMap(frame => metrics.filter(metric => frame.readings[metric].value !== null).map(metric => frame.readings[metric].id));
}
export function verifySource(): Decision {
  return { kind: 'abstain', reason: 'insufficient', evidenceIds: [] };
}
export function select(evidence: FreshnessEvidence, variant: Variant): Decision {
  if (evidence.status !== 'fresh-complete') return verifySource();
  const { frames, thresholds } = evidence.history;
  const last = frames.at(-1)!;
  const active = metrics.filter(m => last.readings[m].value! >= thresholds[m].value);
  if (!active.length) return { kind: 'monitor', evidenceIds: ids([last]) };
  const evidenceIds = ids(frames);
  const cadence = evidence.schedule.intervalMinutes!;
  const clocks = frames.map(f => minute(f.observedAt)!);
  const insufficient = frames.length < 2 || frames.some((f, i) => {
    if (metrics.some(m => f.readings[m].value === null)) return true;
    if (i === 0) return false;
    const gap = clocks[i] - clocks[i - 1];
    return variant === 'S' ? gap !== cadence : gap < 1 || gap > cadence + evidence.clockSkewMinutes;
  });
  if (insufficient) return { kind: 'abstain', reason: 'insufficient', evidenceIds };
  const onsets = active.map(metric => {
    let i = frames.length - 1;
    while (i > 0 && frames[i - 1].readings[metric].value! >= thresholds[metric].value) i--;
    return { metric, onset: clocks[i] };
  }).sort((a, b) => a.onset - b.onset);
  if (onsets.length > 1 && onsets[1].onset - onsets[0].onset <= evidence.clockSkewMinutes) {
    return { kind: 'abstain', reason: 'ambiguous', evidenceIds };
  }
  return { kind: 'investigate', check: checks[onsets[0].metric], evidenceIds };
}

export async function assessFreshness(samples: Signal[], schedule: ScheduleInput, variant: Variant, adapter?: Adapter): Promise<Delivery> {
  const evidence = freshness(samples, schedule);
  const base = { requiresApproval: true, verification: 'verify-telemetry-source', evidence } as const;
  if (evidence.status !== 'fresh-complete') return { ...base, path: 'guard', fault: null, decision: verifySource() };
  const expected = select(evidence, variant);
  // Share the tested abort/clone boundary. Only the verified selection may cross this envelope.
  const result = await assessWindow(samples, async (_, signal) => adapter
    ? adapter(structuredClone(evidence), signal) : expected, (_, decision) => isDeepStrictEqual(expected, decision));
  return result.mode === 'history'
    ? { ...base, path: 'selector', fault: null, decision: result.decision,
      verification: result.decision.kind === 'abstain' && result.decision.reason === 'insufficient' ? 'verify-telemetry-source' : null }
    : { ...base, path: 'fallback', fault: result.reason, decision: verifySource() };
}
