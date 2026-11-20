import { verifySource } from '../m3h/selector';
import { assess as assessJ } from '../m3j/selector';
import type { Evidence as JView } from '../m3j/evidence';
import { resolve, qualified, type Input, type Proofs } from './registry';

export type Variant = 'K0' | 'K';
export type View = {
  version: 'synthetic-calibration-provenance/v1'; trust: 'fixture-attested'; decisionAt: string;
  receiver: Input['receiver']; proofs: Proofs; issues: string[]; telemetry: JView | null;
};
export type Binding = { packet: string; calibration: string; restart: string };
export type Adapter = (view: View, signal: AbortSignal) => Promise<unknown>;

export async function assess(input: Input, arm: Variant, adapter?: Adapter) {
  const trusted = resolve(input);
  const view: View = { version: 'synthetic-calibration-provenance/v1', trust: 'fixture-attested', decisionAt: input.decisionAt,
    receiver: { trusted: input.receiver?.trusted, uncertaintyMs: input.receiver?.uncertaintyMs },
    proofs: trusted.proofs, issues: trusted.issues, telemetry: null };
  const bindings: Binding[] = [];
  if (trusted.issues.length) return { view, path: 'guard' as const, fault: null, decision: verifySource(),
    verification: 'verify-telemetry-source' as const, requiresApproval: true as const, bindings };
  const result = await assessJ(trusted.input, arm === 'K' ? 'J' : 'J0', adapter
    ? (telemetry, signal) => adapter(structuredClone({ ...view, telemetry }), signal) : undefined);
  view.telemetry = result.view;
  const cited = new Set(result.decision.evidenceIds);
  for (const stream of result.view.streams) {
    const proof = trusted.proofs.find(p => p.metric === stream.metric)!;
    for (const p of stream.history) {
      if (cited.has(p.id)) bindings.push({ packet: p.id, calibration: qualified(proof.calibration.head!), restart: qualified(proof.restart.head!) });
    }
  }
  return { ...result, view, bindings };
}
