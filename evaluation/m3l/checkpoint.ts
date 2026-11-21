import { createHash } from 'node:crypto';
import { utc } from '../m3i/evidence';
import type { ControlRecord, Input as KInput } from '../m3k/registry';

export const version = 'synthetic-registry-completeness/v1';
const limit = 4096;
const budgetMs = 60_000;
export type Entry = { seq: number; record: ControlRecord };
export type AuthorityEntry = { seq: number; record: Omit<ControlRecord, 'arrivedAt'> };
export type Statement = {
  registry: string; authority: string; recipient: string; generation: number; count: number;
  root: string; issuedAt: string; through: string; mode: string;
};
export type Input = Omit<KInput, 'records'> & {
  version: string; registry: string; entries: Entry[]; acks: { statement: Statement; arrivedAt: string }[];
};
export type Attested = (digest: string) => boolean;

// Fixture commitments preserve wire strings and list order. Object insertion order carries no meaning.
function canonical(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value !== null && typeof value === 'object') {
    const fields = Object.entries(value).sort(([a],[b]) => a < b ? -1 : Number(a > b));
    return '{' + fields.map(([key, part]) => JSON.stringify(key) + ':' + canonical(part)).join(',') + '}';
  }
  return JSON.stringify(value);
}
export function digest(value: unknown): string {
  return createHash('sha256').update(canonical(value)).digest('hex');
}
// Commitments use the same canonical wire format for receiver replicas and the independent authority log.
export function prefixRoots(entries: AuthorityEntry[], requested: Set<number>) {
  const roots = new Map<number, string>(), running = createHash('sha256').update('[');
  if (requested.has(0)) roots.set(0, running.copy().update(']').digest('hex'));
  for (const [i,e] of entries.entries()) {
    running.update((i ? ',' : '') + canonical(e));
    if (requested.has(i+1)) roots.set(i+1, running.copy().update(']').digest('hex'));
  }
  return roots;
}
export function wire(entry: Entry): AuthorityEntry {
  const { arrivedAt, ...record } = entry.record;
  void arrivedAt;
  return { seq: entry.seq, record };
}
export function kInput(input: Input, records: ControlRecord[]): KInput {
  const { decisionAt, slots, packets, receiver } = input;
  return { decisionAt, slots, packets, receiver, records };
}

type Seal = { statement: Statement; digest: string; arrivedAt: string };
export type Certificate = {
  complete: boolean; issues: string[]; registry: string; horizonMs: number | null;
  lagMs: number | null; seal: Seal | null; missing: [number, number][];
};
const statementKeys = ['authority','count','generation','issuedAt','mode','recipient','registry','root','through'];
export function certify(input: Input, attested: Attested) {
  const t = utc(input.decisionAt), r = input.receiver?.uncertaintyMs;
  const cert: Certificate = { registry: input.registry, complete: false, issues: [], horizonMs: null, lagMs: null, seal: null, missing: [] };
  const issues = new Set<string>();
  const entries = new Map<number, Entry>();
  function finish() {
    cert.issues = [...issues].sort();
    cert.complete = cert.issues.length === 0;
    return { cert, prefix: cert.complete ? [...entries.values()].sort((a,b) => a.seq - b.seq) : [] };
  }
  if (input.version !== version || typeof input.registry !== 'string' || !input.registry.length ||
    input.receiver?.trusted !== true || t === null || !Number.isInteger(r) || r < 0 || r > 2000 ||
    !Array.isArray(input.entries) || !Array.isArray(input.acks)) {
    issues.add('untrusted-receiver-or-registry');
    return finish();
  }
  cert.horizonMs = t + r;
  function received(stamp: unknown) {
    const a = utc(stamp);
    if (a !== null && a - 2 * r > t!) return false;
    if (a === null || a + 2 * r > t!) { issues.add('uncertain-receipt'); return false; }
    return true;
  }
  let visibleEntries = 0;
  for (const e of input.entries) {
    if (!received(e?.record?.arrivedAt)) continue;
    if (++visibleEntries > limit) { issues.add('oversized-registry'); return finish(); }
    if (!Number.isSafeInteger(e.seq) || e.seq < 1 || e.seq > limit) { issues.add('invalid-sequence'); continue; }
    const previous = entries.get(e.seq);
    if (previous && digest(wire(previous)) !== digest(wire(e))) issues.add('sequence-conflict');
    if (!previous || utc(e.record.arrivedAt)! < utc(previous.record.arrivedAt)!) entries.set(e.seq, e);
  }

  const byGeneration = new Map<number, Seal>();
  for (const ack of input.acks) {
    if (!received(ack?.arrivedAt)) continue;
    const s = ack.statement, a = utc(ack.arrivedAt)!;
    const issued = utc(s?.issuedAt), through = utc(s?.through);
    if (!s || Object.keys(s).sort().join() !== statementKeys.join() || s.registry !== input.registry ||
      s.authority !== 'synthetic-registry' || s.recipient !== 'atlas-receiver' || s.mode !== 'effective-finality' ||
      !Number.isSafeInteger(s.generation) || s.generation < 1 || !Number.isSafeInteger(s.count) || s.count < 0 || s.count > limit ||
      typeof s.root !== 'string' || !/^[a-f0-9]{64}$/.test(s.root) || issued === null || through === null ||
      issued > a - r || through < issued || through - issued > budgetMs) {
      issues.add('invalid-acknowledgment'); continue;
    }
    const hash = digest(s);
    if (!attested(hash)) { issues.add('unattested-statement'); continue; }
    const prior = byGeneration.get(s.generation);
    if (prior && prior.digest !== hash) { issues.add('contradictory-generation'); continue; }
    if (!prior || a < utc(prior.arrivedAt)!) byGeneration.set(s.generation, { digest: hash, statement: s, arrivedAt: new Date(a).toISOString() });
  }
  // A disputed generation has no unique head. Do not expose an order-dependent candidate.
  if (issues.has('contradictory-generation') || issues.has('sequence-conflict')) return finish();
  const ordered = [...byGeneration.values()].sort((a,b) => a.statement.generation - b.statement.generation);
  const latest = ordered.at(-1);
  if (!latest) { issues.add('missing-acknowledgment'); return finish(); }
  cert.seal = latest;
  cert.lagMs = t + r - utc(latest.statement.issuedAt)!;
  if (cert.lagMs > budgetMs || utc(latest.statement.through)! < t + r) issues.add('insufficient-horizon');
  const count = latest.statement.count;
  for (let n = 1; n <= count; n++) {
    if (entries.has(n)) continue;
    const start = n;
    while (n < count && !entries.has(n + 1)) n++;
    cert.missing.push([start, n]);
  }
  if (cert.missing.length) issues.add('sequence-gap');
  if ([...entries.keys()].some(n => n > count)) issues.add('unacknowledged-entry');
  const prefix = [...entries.values()].sort((a,b) => a.seq - b.seq).map(wire);
  if (issues.size) return finish();
  const roots = prefixRoots(prefix, new Set(ordered.map(a => a.statement.count)));
  const maxIssued = [-Infinity], minLaterEffective: number[] = [];
  minLaterEffective[count] = Infinity;
  for (const [i, e] of prefix.entries()) {
    const issued = utc(e.record.issuedAt), effective = utc(prefix[count - 1 - i].record.effectiveAt);
    if (issued === null || effective === null) { issues.add('invalid-record-clock'); return finish(); }
    maxIssued.push(Math.max(maxIssued[i], issued));
    minLaterEffective[count - 1 - i] = Math.min(minLaterEffective[count - i], effective);
  }
  let prior: Statement | undefined;
  for (const {statement: s} of ordered) {
    if (prior && (utc(prior.issuedAt)! >= utc(s.issuedAt)! || prior.count > s.count || utc(prior.through)! > utc(s.through)!))
      issues.add('checkpoint-regression');
    if (s.root !== roots.get(s.count)) issues.add('prefix-mismatch');
    if (maxIssued[s.count] > utc(s.issuedAt)! || minLaterEffective[s.count] <= utc(s.through)!) issues.add('record-contradicts-seal');
    prior = s;
  }
  return finish();
}
