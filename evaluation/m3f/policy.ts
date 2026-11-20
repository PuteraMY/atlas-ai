import type { Signal } from '../../src/engine';
import { checks } from '../adapters';
import { metrics, type Decision, type History, type Metric } from '../m3e/history';

export const arms = {
  A: { frames: 1, abstain: false },
  B: { frames: 4, abstain: false },
  C: { frames: 1, abstain: true },
  D: { frames: 4, abstain: true },
} as const;
export type Arm = keyof typeof arms;
export const armIds: Arm[] = ['A', 'B', 'C', 'D'];

export function project(samples: Signal[], arm: Arm) {
  return samples.slice(-arms[arm].frames);
}

const precedence: Metric[] = ['errors', 'cpu', 'latency'];
function minute(time: string) {
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
}

// The selector sees only its assigned evidence and permission to abstain.
export function choose(history: History, allowAbstention: boolean): Decision {
  const { frames, thresholds } = history;
  const last = frames.at(-1);
  if (!last || metrics.some(m => last.readings[m].value === null)) throw new Error('Complete terminal snapshot required');
  const ids = (visible: History['frames']) => visible.flatMap(f => metrics.map(m => f.readings[m].id));
  const active = precedence.filter(m => last.readings[m].value! >= thresholds[m].value);
  if (!active.length) return { kind: 'monitor', evidenceIds: ids([last]) };

  const evidenceIds = ids(frames);
  const insufficient = frames.some((f, i) => metrics.some(m => f.readings[m].value === null)
    || (i > 0 && minute(f.observedAt) - minute(frames[i - 1].observedAt) !== 5));
  let candidates = active;
  if (!insufficient) {
    const starts = active.map(metric => {
      let i = frames.length - 1;
      while (i > 0 && frames[i - 1].readings[metric].value! >= thresholds[metric].value) i--;
      return i;
    });
    const earliest = Math.min(...starts);
    candidates = active.filter((_, i) => starts[i] === earliest);
  }
  if (allowAbstention && (insufficient || candidates.length > 1)) {
    return { kind: 'abstain', reason: insufficient ? 'insufficient' : 'ambiguous', evidenceIds };
  }
  return { kind: 'investigate', check: checks[candidates[0]], evidenceIds };
}
