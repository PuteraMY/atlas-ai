import { isDeepStrictEqual } from 'node:util';
import { checks, type FaultReason } from '../adapters';
import { assessWindow } from '../m3e/assessment';
import type { Decision, Metric } from '../m3e/history';
import { verifySource } from '../m3h/selector';
import { evidence, type Evidence, type Input } from './evidence';

export type Variant = 'I0' | 'I';
export type Adapter = (e: Evidence, signal: AbortSignal) => Promise<unknown>;
export function choose(view: Evidence, arm: Variant): Decision {
  if (view.streams.some(s => s.status !== 'fresh')) return verifySource();
  const active = view.streams.filter(s => s.history.at(-1)!.value! >= s.threshold);
  const evidenceIds = view.streams.flatMap(s => {
    const cited = arm === 'I' && active.includes(s) ? s.history : s.history.slice(-1);
    return cited.filter(p => p.value !== null).map(p => p.id);
  });
  if (!active.length) return { kind: 'monitor', evidenceIds };
  const ambiguous = { kind: 'abstain', reason: 'ambiguous', evidenceIds } as const;
  if (arm === 'I0') return active.length === 1 ? { kind: 'investigate', check: checks[active[0].metric], evidenceIds } : ambiguous;
  const onsets: { metric: Metric; early: number; late: number }[] = [];
  for (const stream of active) {
    const { history, intervalSec, skewSec, threshold } = stream;
    if (history.length < 2 || history.some((p, i) => p.value === null ||
      (i > 0 && p.observedMs - history[i - 1].observedMs > (intervalSec + 2 * skewSec) * 1000))) {
      return { kind: 'abstain', reason: 'insufficient', evidenceIds };
    }
    let i = history.length - 1;
    while (i > 0 && history[i - 1].value! >= threshold) i--;
    onsets.push({ metric: stream.metric, early: history[i].observedMs - skewSec * 1000, late: history[i].observedMs + skewSec * 1000 });
  }
  const winner = onsets.find(a => onsets.every(b => a === b || a.late < b.early));
  return winner ? { kind: 'investigate', check: checks[winner.metric], evidenceIds } : ambiguous;
}
export async function assess(input: Input, arm: Variant, adapter?: Adapter) {
  const view = evidence(input);
  // Validate all visible packets first, then restrict the snapshot arm's actual information.
  if (arm === 'I0') view.streams = view.streams.map(s => ({ ...s, history: s.history.slice(-1) }));
  function deliver(path: 'guard' | 'selector' | 'fallback', decision: Decision, fault: FaultReason | null = null) {
    return { view, decision, path, fault, requiresApproval: true as const,
      verification: decision.kind === 'abstain' && decision.reason === 'insufficient' ? 'verify-telemetry-source' as const : null };
  }
  if (view.streams.some(s => s.status !== 'fresh')) return deliver('guard', verifySource());
  const expected = choose(view, arm);
  // Only the existing offline deadline, cloning and validation boundary is needed for native source evidence.
  const result = await assessWindow([], async (_, signal) => adapter ? adapter(structuredClone(view), signal) : expected,
    (_, raw) => isDeepStrictEqual(raw, expected));
  return result.mode === 'history' ? deliver('selector', result.decision) : deliver('fallback', verifySource(), result.reason);
}
