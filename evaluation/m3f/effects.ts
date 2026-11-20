import { pairedMean } from '../m3d/paired';
import type { Arm } from './policy';

export type Outcomes = Record<Arm, number>;
const contrasts = {
  historyWithoutAbstention: (x: Outcomes) => x.B - x.A,
  historyWithAbstention: (x: Outcomes) => x.D - x.C,
  abstentionWithSnapshot: (x: Outcomes) => x.C - x.A,
  abstentionWithHistory: (x: Outcomes) => x.D - x.B,
  combined: (x: Outcomes) => x.D - x.A,
  historyMain: (x: Outcomes) => ((x.B - x.A) + (x.D - x.C)) / 2,
  abstentionMain: (x: Outcomes) => ((x.C - x.A) + (x.D - x.B)) / 2,
  interaction: (x: Outcomes) => (x.D - x.B) - (x.C - x.A),
};

export function effects(rows: { stratum: string; cluster: string; outcomes: Outcomes }[]) {
  const results = {} as Record<keyof typeof contrasts, ReturnType<typeof pairedMean>>;
  for (const key of Object.keys(contrasts) as (keyof typeof contrasts)[]) {
    results[key] = pairedMean(rows.map(r => ({ stratum: r.stratum, cluster: r.cluster, delta: contrasts[key](r.outcomes) })));
  }
  return results;
}
