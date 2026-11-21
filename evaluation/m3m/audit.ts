import { isDeepStrictEqual } from 'node:util';
import { utc } from '../m3i/evidence';
import { digest, type AuthorityEntry, type Statement } from '../m3l/checkpoint';
import { nodes, violations, witnessVersion, type Command, type Node, type Run } from './authority';
import type { assess, Input } from './selector';

// A separate serial specification has one elected writer, one committed index and one irrevocable fence.
// Majority intersection should make every accepted or rejected transition observationally equivalent.
export function auditSchedule(registry: string, commands: Command[], run: Run, expected: AuthorityEntry[]) {
  const issues = violations(run, expected);
  const down = new Set<Node>(),
    log: AuthorityEntry[] = [];
  let partitions: Node[][] = [[...nodes]],
    term = 0,
    owner: Node | null = null,
    revision = 0,
    lastSeal: Statement | undefined;
  const issuances = [];
  for (const [step, c] of commands.entries()) {
    let accept = true;
    if (c.op === 'network') partitions = c.groups;
    else if (c.op === 'crash') down.add(c.node);
    else if (c.op === 'restart') down.delete(c.node);
    else if ('voters' in c && ['elect', 'append', 'seal'].includes(c.op)) {
      const members = new Set(c.voters);
      accept =
        members.has(c.leader) &&
        members.size >= 2 &&
        members.size === c.voters.length &&
        partitions.some((group) => [...members].every((n) => group.includes(n) && !down.has(n))) &&
        Number.isSafeInteger(c.term) &&
        (c.op === 'elect' ? c.term > term : c.leader === owner && c.term === term);
      if (accept && c.op === 'elect') {
        term = c.term;
        owner = c.leader;
      }
      if (accept && c.op === 'append') {
        const issued = utc(c.entry?.record?.issuedAt),
          effective = utc(c.entry?.record?.effectiveAt);
        accept =
          !!c.entry &&
          c.entry.seq === log.length + 1 &&
          issued !== null &&
          issued <= utc(c.at)! &&
          effective !== null &&
          (!lastSeal || effective > utc(lastSeal.through)!) &&
          !Object.hasOwn(c.entry.record, 'arrivedAt');
        if (accept) {
          log.push(c.entry);
          revision++;
        }
      }
      if (accept && c.op === 'seal') {
        const s = c.statement,
          at = utc(c.at)!,
          end = utc(s?.through);
        accept =
          !!s &&
          typeof registry === 'string' &&
          registry.length > 0 &&
          log.length <= 4096 &&
          isDeepStrictEqual(Object.keys(s).sort(), [
            'authority',
            'count',
            'generation',
            'issuedAt',
            'mode',
            'recipient',
            'registry',
            'root',
            'through'
          ]) &&
          s.registry === registry &&
          s.authority === 'synthetic-registry' &&
          s.recipient === 'atlas-receiver' &&
          s.mode === 'effective-finality' &&
          s.count === log.length &&
          s.root === digest(log) &&
          utc(s.issuedAt) === at &&
          end !== null &&
          end >= at &&
          end - at <= 60000 &&
          Number.isSafeInteger(s.generation) &&
          s.generation > (lastSeal?.generation ?? 0) &&
          (!lastSeal || (at > utc(lastSeal.issuedAt)! && end >= utc(lastSeal.through)!));
        if (accept) {
          lastSeal = s;
          revision++;
          issuances.push({
            at,
            step,
            statement: s,
            proof: {
              version: witnessVersion,
              registry,
              term,
              leader: owner,
              voters: [...members].sort(),
              revision,
              ack: digest(s)
            }
          });
        }
      }
    } else accept = false;
    if (run.trace[step]?.accepted !== accept) issues.push('transition-mismatch-at-' + step);
  }
  if (
    run.trace.length !== commands.length ||
    !isDeepStrictEqual(issuances, run.seals) ||
    !isDeepStrictEqual(log, expected)
  )
    issues.push('serial-history-mismatch');
  return issues;
}

export type Delivery = Awaited<ReturnType<typeof assess>>;
export function auditWitness(input: Input, d: Delivery, run: Pick<Run, 'seals'>) {
  const a = d.authority,
    inner = d.inner;
  if (!a.complete)
    return !inner && !a.selected && !a.witnesses.length && !d.links.length && a.issues.length > 0;
  if (
    !inner ||
    !inner.certificate.complete ||
    !a.selected ||
    a.version !== witnessVersion ||
    a.issues.length ||
    !a.witnesses.length ||
    !isDeepStrictEqual(a.selected, a.witnesses.at(-1)) ||
    a.selected.proof.ack !== inner.certificate.seal?.digest ||
    !isDeepStrictEqual(d.decision, inner.decision) ||
    d.requiresApproval !== inner.requiresApproval ||
    d.fault !== inner.fault ||
    d.path !== inner.path ||
    d.verification !== inner.verification
  )
    return false;
  const r = input.registryInput,
    t = utc(r.decisionAt)!,
    error = r.receiver.uncertaintyMs;
  const visibleAcks = new Set(
    r.acks.filter((v) => utc(v.arrivedAt)! + 2 * error <= t).map((v) => digest(v.statement))
  );
  const sortedAcks = [
    ...new Map(
      r.acks.filter((v) => utc(v.arrivedAt)! + 2 * error <= t).map((v) => [digest(v.statement), v.statement])
    )
  ]
    .sort(([, left], [, right]) => left.generation - right.generation)
    .map(([hash]) => hash);
  if (
    !isDeepStrictEqual(
      a.witnesses.map((w) => w.proof.ack),
      sortedAcks
    )
  )
    return false;
  const seen = new Map<string, number>();
  for (const receipt of input.receipts) {
    const arrival = utc(receipt?.arrivedAt);
    if (arrival === null) return false;
    if (arrival - 2 * error > t) continue;
    if (arrival + 2 * error > t || !receipt.proof) return false;
    const issued = run.seals.find((s) => isDeepStrictEqual(receipt.proof, s.proof));
    if (!issued || issued.at > arrival - error || !visibleAcks.has(issued.proof.ack)) return false;
    const key = digest(receipt.proof);
    seen.set(key, Math.min(seen.get(key) ?? Infinity, arrival));
  }
  if (
    seen.size !== a.witnesses.length ||
    !isDeepStrictEqual(new Set(a.witnesses.map((w) => w.proof.ack)), visibleAcks)
  )
    return false;
  return (
    a.witnesses.every((w) => digest(w.proof) === w.digest && seen.get(w.digest) === utc(w.arrivedAt)) &&
    isDeepStrictEqual(
      d.links,
      inner.links.map((link) => ({ ...link, witness: a.selected!.digest }))
    )
  );
}
