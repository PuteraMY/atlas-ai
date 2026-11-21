import { isDeepStrictEqual } from 'node:util';
import { verifySource } from '../m3h/selector';
import { utc } from '../m3i/evidence';
import { certify, digest, type Input as Receiver, type Attested } from '../m3l/checkpoint';
import { assess as assessL, type Adapter as LAdapter } from '../m3l/selector';
import { majority, positive, witnessVersion, type Proof } from './authority';

export type Input = { registryInput: Receiver; receipts: { proof: Proof; arrivedAt: string }[] };
export type Variant = 'M0' | 'M';
type Witness = { proof: Proof; digest: string; arrivedAt: string };
export type AuthorityEvidence = {
  version: typeof witnessVersion;
  complete: boolean;
  issues: string[];
  witnesses: Witness[];
  selected: Witness | null;
};
export type Adapter = (
  view: Parameters<LAdapter>[0] & { authority: AuthorityEvidence },
  signal: AbortSignal
) => Promise<unknown>;
type Trust = { statement: Attested; witness: Attested };

export function verify(input: Input, trust: Trust): AuthorityEvidence {
  const r = input.registryInput,
    { cert } = certify(r, trust.statement);
  const issues = new Set(cert.issues);
  const byAck = new Map<string, Witness>(),
    t = utc(r.decisionAt),
    error = r.receiver?.uncertaintyMs;
  const witnesses: Witness[] = [];
  let selected: Witness | null = null;
  if (cert.complete && t !== null && Array.isArray(input.receipts)) {
    const visible = r.acks.filter((a) => utc(a.arrivedAt)! + 2 * error <= t);
    const acks = new Map(visible.map((a) => [digest(a.statement), a.statement]));
    for (const receipt of input.receipts) {
      const arrival = utc(receipt?.arrivedAt);
      if (arrival !== null && arrival - 2 * error > t) continue;
      if (arrival === null || arrival + 2 * error > t) {
        issues.add('uncertain-witness-receipt');
        continue;
      }
      const p = receipt.proof,
        s = acks.get(p?.ack);
      if (
        !p ||
        !s ||
        p.version !== witnessVersion ||
        p.registry !== r.registry ||
        !positive(p.term) ||
        !positive(p.revision) ||
        !majority(p.voters, p.leader) ||
        !isDeepStrictEqual(p.voters, [...p.voters].sort()) ||
        utc(s.issuedAt)! > arrival - error ||
        !isDeepStrictEqual(Object.keys(p).sort(), [
          'ack',
          'leader',
          'registry',
          'revision',
          'term',
          'version',
          'voters'
        ])
      ) {
        issues.add('invalid-witness');
        continue;
      }
      const hash = digest(p);
      if (!trust.witness(hash)) {
        issues.add('unissued-witness');
        continue;
      }
      const prior = byAck.get(p.ack);
      if (prior && prior.digest !== hash) {
        issues.add('conflicting-witness');
        continue;
      }
      if (!prior || utc(prior.arrivedAt)! > arrival)
        byAck.set(p.ack, { proof: p, digest: hash, arrivedAt: new Date(arrival).toISOString() });
    }
    let prior: Proof | undefined;
    for (const [hash] of [...acks].sort(([, a], [, b]) => a.generation - b.generation)) {
      const w = byAck.get(hash);
      if (!w) {
        issues.add('missing-witness');
        continue;
      }
      const p = w.proof;
      if (
        !issues.has('conflicting-witness') &&
        prior &&
        (p.revision <= prior.revision ||
          p.term < prior.term ||
          (p.term === prior.term && p.leader !== prior.leader))
      )
        issues.add('witness-regression');
      witnesses.push(w);
      prior = p;
    }
    if (!issues.size) selected = byAck.get(cert.seal!.digest)!;
  } else if (!Array.isArray(input.receipts)) issues.add('missing-witness-stream');
  return {
    version: witnessVersion,
    complete: selected !== null,
    issues: [...issues].sort(),
    witnesses: issues.size ? [] : witnesses,
    selected
  };
}
export async function assess(input: Input, arm: Variant, trust: Trust, adapter?: Adapter) {
  const authority = verify(input, trust);
  if (!authority.complete)
    return {
      authority,
      inner: null,
      links: [],
      decision: verifySource(),
      requiresApproval: true as const,
      path: 'guard' as const,
      fault: null,
      verification: 'verify-telemetry-source' as const
    };
  const inner = await assessL(
    input.registryInput,
    arm === 'M' ? 'L' : 'L0',
    trust.statement,
    adapter
      ? (view, signal) => adapter({ ...view, authority: structuredClone(authority) }, signal)
      : undefined
  );
  const links = inner.links.map((link) => ({ ...link, witness: authority.selected!.digest }));
  const { decision, requiresApproval, path, fault, verification } = inner;
  return { authority, inner, links, decision, requiresApproval, path, fault, verification };
}
