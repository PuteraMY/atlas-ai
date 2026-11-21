import { verifySource } from '../m3h/selector';
import { utc } from '../m3i/evidence';
import { qualified, type ControlRecord } from '../m3k/registry';
import { assess as assessK, type View as KView } from '../m3k/selector';
import { certify, kInput, type Attested, type Certificate, type Entry, type Input } from './checkpoint';

export type Arm = 'L0' | 'L';
export type Adapter = (view: { certificate: Certificate; evidence: KView }, signal: AbortSignal) => Promise<unknown>;
export type Link = {packet: string; acknowledgment: string; registry: string; calibrationSeq: number; restartSeq: number};

function headSequence(prefix: Entry[], head: ControlRecord) {
  // Identical retransmissions can occupy several positions. Bind the first committed instance of this revision.
  return prefix.find(e => qualified(e.record) === qualified(head) && e.record.action === head.action &&
    utc(e.record.issuedAt) === utc(head.issuedAt) && utc(e.record.effectiveAt) === utc(head.effectiveAt))!.seq;
}
export async function assess(input: Input, arm: Arm, attested: Attested, adapter?: Adapter) {
  const {cert, prefix} = certify(input, attested);
  const links: Link[] = [];
  if (!cert.complete) return { certificate: cert, links, inner: null, path: 'guard' as const, fault: null,
    decision: verifySource(), requiresApproval: true as const, verification: 'verify-telemetry-source' as const };
  const inner = await assessK(kInput(input, prefix.map(e => e.record)), arm === 'L' ? 'K' : 'K0',
    adapter ? (evidence, signal) => adapter({ certificate: structuredClone(cert), evidence }, signal) : undefined);
  for (const b of inner.bindings) {
    const p = inner.view.proofs.find(x => x.calibration.head && qualified(x.calibration.head) === b.calibration)!;
    links.push({packet: b.packet, acknowledgment: cert.seal!.digest, registry: cert.registry,
      calibrationSeq: headSequence(prefix, p.calibration.head!), restartSeq: headSequence(prefix, p.restart.head!)});
  }
  const {decision, path, fault, requiresApproval, verification} = inner;
  return {certificate: cert, links, inner, decision, path, fault, requiresApproval, verification};
}
