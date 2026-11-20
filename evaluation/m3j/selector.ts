import { isDeepStrictEqual } from 'node:util';
import { checks, type FaultReason } from '../adapters';
import { assessWindow } from '../m3e/assessment';
import type { Decision } from '../m3e/history';
import { verifySource } from '../m3h/selector';
import { project, type Evidence, type Input } from './evidence';

export type Variant = 'J0' | 'J';
export type Adapter = (view: Evidence, signal: AbortSignal) => Promise<unknown>;
export function choose(view: Evidence, arm: Variant): Decision {
  if (view.streams.some(s => s.status !== 'fresh')) return verifySource();
  const active = view.streams.filter(s => s.history.at(-1)!.value! >= s.threshold);
  const evidenceIds = view.streams.flatMap(s => (arm === 'J' && active.includes(s) ? s.history : s.history.slice(-1))
    .filter(p => p.value !== null).map(p => p.id));
  if (!active.length) return { kind: 'monitor', evidenceIds };
  const ambiguous = { kind: 'abstain', reason: 'ambiguous', evidenceIds } as const;
  if (arm === 'J0') return active.length === 1 ? { kind: 'investigate', check: checks[active[0].metric], evidenceIds } : ambiguous;
  const onsets: Evidence['streams'][number]['history'] = [];
  for (const s of active) {
    const maxGap = s.control!.intervalSec * 1000 + 2 * s.skewMs;
    if (s.history.length < 2 || s.history.some((p, i) => p.value === null || (i > 0 && p.centerMs - s.history[i - 1].centerMs > maxGap))) {
      return { kind: 'abstain', reason: 'insufficient', evidenceIds };
    }
    let start = s.history.length - 1;
    while (start && s.history[start - 1].value! >= s.threshold) start--;
    onsets.push(s.history[start]);
  }
  const first = onsets.find(a => onsets.every(b => a === b || a.highMs < b.lowMs));
  return first ? { kind: 'investigate', check: checks[first.metric], evidenceIds } : ambiguous;
}
export async function assess(input: Input, arm: Variant, adapter?: Adapter) {
  const view = project(input);
  view.streams = view.streams.map(s => arm === 'J' && (s.history.at(-1)?.value ?? -Infinity) >= s.threshold
    ? s : { ...s, history: s.history.slice(-1) });
  function deliver(path: 'guard' | 'selector' | 'fallback', decision: Decision, fault: FaultReason | null = null) {
    return { view, path, decision, fault, requiresApproval: true as const,
      verification: decision.kind === 'abstain' && decision.reason === 'insufficient' ? 'verify-telemetry-source' as const : null };
  }
  if (view.streams.some(s => s.status !== 'fresh')) return deliver('guard', verifySource());
  const expected = choose(view, arm);
  const result = await assessWindow([], async (_, signal) => adapter ? adapter(structuredClone(view), signal) : expected,
    (_, raw) => isDeepStrictEqual(raw, expected));
  return result.mode === 'history' ? deliver('selector', result.decision) : deliver('fallback', verifySource(), result.reason);
}
