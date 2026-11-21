import { isDeepStrictEqual } from 'node:util';
import { utc } from '../m3i/evidence';
import { qualified } from '../m3k/registry';
import { digest, prefixRoots, version, wire, type Attested, type AuthorityEntry, type Input } from './checkpoint';
import type { assess } from './selector';

export type Delivery = Awaited<ReturnType<typeof assess>>;

// This path has the authority's complete log. It is invoked only after all policies finish.
export function auditCertificate(input: Input, log: AuthorityEntry[], d: Delivery, attested: Attested) {
  const c = d.certificate, t = utc(input.decisionAt), r = input.receiver.uncertaintyMs;
  if (!c.complete) return !d.inner && !d.links.length && c.issues.length > 0;
  if (input.version !== version || typeof input.registry !== 'string' || !input.registry.length || t === null || !c.seal || !d.inner || c.issues.length || c.missing.length || c.registry !== input.registry ||
    !input.receiver.trusted || !Number.isInteger(r) || r < 0 || r > 2000 || c.horizonMs !== t + r) return false;
  const {statement: s} = c.seal, oracle = [...log].sort((a,b) => a.seq - b.seq);
  const prefix = oracle.slice(0,s.count);
  if (oracle.some((e,i) => e.seq !== i + 1) || prefix.length !== s.count || digest(prefix) !== s.root ||
    digest(s) !== c.seal.digest || !attested(c.seal.digest) || s.registry !== input.registry || s.recipient !== 'atlas-receiver' ||
    s.mode !== 'effective-finality' || s.authority !== 'synthetic-registry' || utc(s.through)! < t + r ||
    c.lagMs !== t + r - utc(s.issuedAt)! || c.lagMs > 60_000) return false;
  const visible = <T>(items: T[], stamp: (item:T) => unknown) => items.filter(item => {
    const a = utc(stamp(item));
    return a === null || a - 2*r <= t;
  });
  const acks = visible(input.acks, a => a.arrivedAt);
  const deliveries = acks.filter(a => isDeepStrictEqual(a.statement,s)).map(a => utc(a.arrivedAt));
  if (!deliveries.length || deliveries.some(a => a === null) || utc(c.seal.arrivedAt) !== deliveries.reduce<number>((min,a) => Math.min(min,a!), Infinity)) return false;
  const unique = new Map<number, typeof s>();
  const fields = ['authority','count','generation','issuedAt','mode','recipient','registry','root','through'];
  for (const ack of acks) {
    const a = ack.statement, received = utc(ack.arrivedAt), issued = utc(a?.issuedAt), through = utc(a?.through);
    if (!a || !isDeepStrictEqual(Object.keys(a).sort(),fields) || received === null || issued === null || through === null ||
      received + 2*r > t || issued > received - r || through < issued || through > issued + 60_000 ||
      !Number.isSafeInteger(a.generation) || a.generation < 1 || a.generation > s.generation ||
      a.registry !== s.registry || a.authority !== s.authority || a.recipient !== s.recipient || a.mode !== s.mode ||
      !attested(digest(a)) || !Number.isSafeInteger(a.count) || a.count < 0 || a.count > 4096 || a.count > oracle.length) return false;
    const prior = unique.get(a.generation);
    if (prior && !isDeepStrictEqual(prior,a)) return false;
    unique.set(a.generation,a);
  }
  const ordered = [...unique.values()].sort((a,b) => a.generation-b.generation);
  const roots = prefixRoots(oracle, new Set(ordered.map(a => a.count)));
  const earliestEffective = [Infinity];
  for (let i = oracle.length-1; i >= 0; i--) {
    const effective = utc(oracle[i].record.effectiveAt);
    if (effective === null) return false;
    earliestEffective.push(Math.min(earliestEffective.at(-1)!,effective));
  }
  let last = 0, maxIssued = -Infinity;
  for (const [i,a] of ordered.entries()) {
    const prior = ordered[i-1], issued = utc(a.issuedAt)!, through = utc(a.through)!;
    if (prior && (a.count < prior.count || issued <= utc(prior.issuedAt)! || through < utc(prior.through)!)) return false;
    while (last < a.count) {
      const recordTime = utc(oracle[last++].record.issuedAt);
      if (recordTime === null) return false;
      maxIssued = Math.max(maxIssued,recordTime);
    }
    if (a.root !== roots.get(a.count) || maxIssued > issued || earliestEffective[oracle.length-a.count] <= through) return false;
  }
  const entries = visible(input.entries, e => e.record.arrivedAt);
  if (entries.length > 4096 || new Set(entries.map(e => e.seq)).size !== s.count || entries.some(e => utc(e.record.arrivedAt) === null ||
    utc(e.record.arrivedAt)! + 2*r > t || !isDeepStrictEqual(wire(e), prefix[e.seq-1]))) return false;
  if (!isDeepStrictEqual(d.inner.decision, d.decision) || d.inner.requiresApproval !== d.requiresApproval ||
    d.inner.path !== d.path || d.inner.fault !== d.fault || d.inner.verification !== d.verification || d.links.length !== d.inner.bindings.length) return false;
  return d.links.every((link,i) => {
    const binding = d.inner!.bindings[i];
    const proof = d.inner!.view.proofs.find(p => p.calibration.head && qualified(p.calibration.head) === binding.calibration);
    return link.packet === binding.packet && link.registry === s.registry && link.acknowledgment === c.seal!.digest &&
      ([['calibration',link.calibrationSeq],['restart',link.restartSeq]] as const).every(([kind,seq]) => {
        const record = prefix[seq-1]?.record, head = proof?.[kind].head;
        return record && head && record.action === 'grant' && qualified(record) === binding[kind] &&
          utc(record.issuedAt) === utc(head.issuedAt) && utc(record.effectiveAt) === utc(head.effectiveAt);
      });
  });
}
