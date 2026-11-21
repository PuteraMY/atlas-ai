import { verifySource } from '../m3h/selector';
import { utc } from '../m3i/evidence';
import { digest, type Attested } from '../m3l/checkpoint';
import { assess as assessM, type Input, type Adapter as MAdapter } from '../m3m/selector';
export type { Input } from '../m3m/selector';
export type Variant = 'N0' | 'N';
export type ReceiptEvidence = {
  witness: string;
  tx: string;
  checksum: string;
  revision: number;
  commitAt: number;
  sendAt: number;
};
export type Lookup = (hash: string, latestSend: number) => ReceiptEvidence | undefined;
export type Adapter = (
  view: Parameters<MAdapter>[0] & { durability: ReceiptEvidence[] },
  signal: AbortSignal
) => Promise<unknown>;
export async function assess(
  input: Input,
  arm: Variant,
  statement: Attested,
  lookup: Lookup,
  adapter?: Adapter
) {
  const evidence = new Map<string, ReceiptEvidence>(),
    r = input.registryInput,
    t = utc(r.decisionAt),
    error = r.receiver?.uncertaintyMs;
  const issues = new Set<string>();
  if (
    t === null ||
    r.receiver?.trusted !== true ||
    !Number.isInteger(error) ||
    error < 0 ||
    error > 2000 ||
    !Array.isArray(input.receipts)
  )
    issues.add('untrusted-receipt-clock');
  else
    for (const receipt of input.receipts) {
      const a = utc(receipt?.arrivedAt);
      if (a !== null && a - 2 * error > t) continue;
      if (a === null || a + 2 * error > t || !receipt.proof) {
        issues.add('uncertain-durable-receipt');
        continue;
      }
      const hash = digest(receipt.proof),
        record = lookup(hash, a - error);
      if (
        !record ||
        record.witness !== hash ||
        typeof record.tx !== 'string' ||
        !record.tx.length ||
        !/^[0-9a-f]{64}$/.test(record.checksum) ||
        !Number.isSafeInteger(record.commitAt) ||
        !Number.isSafeInteger(record.sendAt) ||
        record.revision !== receipt.proof.revision ||
        record.sendAt > a - error ||
        record.sendAt < record.commitAt
      )
        issues.add('no-timely-durable-transmission');
      else evidence.set(hash, record);
    }
  if (issues.size)
    return {
      inner: null,
      durability: [],
      links: [],
      complete: false,
      issues: [...issues].sort(),
      decision: verifySource(),
      fault: null,
      path: 'guard' as const,
      requiresApproval: true as const,
      verification: 'verify-telemetry-source' as const
    };
  const durability = [...evidence.values()].sort((a, b) => a.witness.localeCompare(b.witness));
  const inner = await assessM(
    input,
    arm === 'N' ? 'M' : 'M0',
    { statement, witness: (h) => evidence.has(h) },
    adapter
      ? (view, signal) => adapter({ ...view, durability: structuredClone(durability) }, signal)
      : undefined
  );
  const links = inner.links.map((link) => ({ ...link, durable: evidence.get(link.witness)! }));
  const { decision, requiresApproval, path, fault, verification } = inner;
  return {
    inner,
    complete: inner.authority.complete,
    issues: inner.authority.issues,
    durability,
    links,
    decision,
    requiresApproval,
    path,
    fault,
    verification
  };
}
