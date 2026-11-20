import { isDeepStrictEqual } from 'node:util';
import { metrics, type Metric } from '../m3e/history';
import { profiles, utc } from '../m3i/evidence';
import { project, type Input as JInput, type Ledger } from '../m3j/evidence';

export type Kind = 'calibration' | 'restart';
export type ControlRecord = {
  id: string; source: string; kind: Kind; action: 'grant' | 'revoke'; parent: string | null;
  authority: string; custody: string; observedAt: string; issuedAt: string; arrivedAt: string; effectiveAt: string;
  epoch?: string; offsetMs?: number; calibrationErrorMs?: number; driftPpm?: number;
  previousEpoch?: string | null; cadenceAt?: string; intervalSec?: number;
};
export type Input = Omit<JInput, 'sources'> & { records: ControlRecord[] };
const idOK = (v: unknown): v is string => typeof v === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(v);
const epochOK = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
const bounded = (v: unknown, a: number, b: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= a && v <= b;
const iso = (ms: number) => new Date(ms).toISOString();
export const qualified = (r: Pick<ControlRecord, 'source' | 'kind' | 'id'>) => JSON.stringify([r.source, r.kind, r.id]);

export function validGrant(r: ControlRecord, metric: Metric) {
  if (!epochOK(r.epoch)) return false;
  if (r.kind === 'calibration') return bounded(r.offsetMs, -120000, 120000) && bounded(r.calibrationErrorMs, 0, 2000) && bounded(r.driftPpm, 0, 200);
  const cadence = utc(r.cadenceAt), effective = utc(r.effectiveAt);
  const base = profiles[metric].intervalSec;
  return (r.previousEpoch === null || (epochOK(r.previousEpoch) && r.previousEpoch !== r.epoch))
    && cadence !== null && effective !== null && cadence >= effective && [base / 2, base, base * 2].includes(r.intervalSec!);
}

type Chain = { chain: ControlRecord[]; head: ControlRecord | null; issue: string | null };
function lineage(items: ControlRecord[]): Chain {
  const fail = (issue: string, chain: ControlRecord[] = []): Chain => ({ issue, chain, head: null });
  const unique = new Map<string, ControlRecord>();
  for (const item of items) {
    const prior = unique.get(item.id);
    if (prior && !isDeepStrictEqual({ ...prior, arrivedAt: item.arrivedAt }, item)) return fail('conflicting-id');
    if (!prior || utc(item.arrivedAt)! < utc(prior.arrivedAt)!) unique.set(item.id, item);
  }
  if (!unique.size) return fail('missing');
  // A valid lineage has strictly increasing issue times. Checking its predecessor at each step detects forks, cycles and gaps.
  const chain = [...unique.values()].sort((a, b) => utc(a.issuedAt)! - utc(b.issuedAt)! || a.id.localeCompare(b.id));
  if (chain[0].parent !== null || chain[0].action !== 'grant') return fail('invalid-root');
  for (let i = 1; i < chain.length; i++) {
    const prev = chain[i - 1], next = chain[i];
    if (next.parent !== prev.id || utc(next.issuedAt)! <= utc(prev.issuedAt)! || utc(next.effectiveAt)! < utc(prev.effectiveAt)!
      || (next.action === 'revoke' && prev.action !== 'grant')) return fail('invalid-lineage');
  }
  if (chain[0].kind === 'restart') {
    const seen = new Set<string>();
    let last: ControlRecord | undefined;
    for (const grant of chain.filter(item => item.action === 'grant')) {
      if (last && grant.epoch === last.epoch && grant.previousEpoch !== last.previousEpoch) return fail('conflicting-epoch-predecessor');
      if (grant.epoch !== last?.epoch && (seen.has(grant.epoch!) || (last && grant.previousEpoch !== last.epoch))) return fail('broken-epoch-history');
      if (grant.previousEpoch) seen.add(grant.previousEpoch);
      seen.add(grant.epoch!);
      last = grant;
    }
  }
  const head = chain.at(-1)!;
  return head.action === 'revoke' ? fail('revoked', chain) : { chain, head, issue: null };
}

function scan(input: Input, flatten: boolean) {
  const entries: ControlRecord[] = [], issues = new Set<string>();
  const t = utc(input.decisionAt), r = input.receiver?.uncertaintyMs;
  if (t === null || input.receiver?.trusted !== true || !bounded(r, 0, 2000) || !Array.isArray(input.records))
    return { entries, issues: ['untrusted-receiver-or-registry'] };
  for (const record of input.records) {
    const arrival = utc(record?.arrivedAt);
    if (arrival !== null && arrival - 2 * r > t) continue;
    if (arrival === null || arrival + 2 * r > t) { issues.add('uncertain-record-arrival'); continue; }
    const observed = utc(record.observedAt), issued = utc(record.issuedAt), effective = utc(record.effectiveAt);
    const metric = metrics.find(m => profiles[m].source === record.source);
    if (!metric || !idOK(record.id)
      || observed === null || issued === null || effective === null || observed > issued || issued > arrival - r) {
      issues.add('invalid-envelope'); continue;
    }
    if (!flatten && (record.authority !== 'synthetic-registry' || record.custody !== 'fixture-attested')) {
      issues.add('unverifiable-envelope'); continue;
    }
    if (effective > t + r) continue;
    if (effective > t - r) { issues.add('uncertain-effective-time'); continue; }
    if (!['restart','calibration'].includes(record.kind) || (!flatten && ((record.parent !== null && !idOK(record.parent))
      || !['grant','revoke'].includes(record.action)))) { issues.add('invalid-lifecycle'); continue; }
    if (flatten && record.action !== 'grant') continue;
    if (!flatten && record.action === 'grant' && !validGrant(record, metric)) { issues.add('invalid-grant'); continue; }
    const normalized: ControlRecord = {
      id: record.id, source: record.source, kind: record.kind, action: record.action, parent: record.parent,
      authority: record.authority, custody: record.custody, arrivedAt: iso(arrival), observedAt: iso(observed),
      issuedAt: iso(issued), effectiveAt: iso(effective),
    };
    if (record.action === 'grant') {
      normalized.epoch = record.epoch;
      if (record.kind === 'restart') Object.assign(normalized, { intervalSec: record.intervalSec, previousEpoch: record.previousEpoch, cadenceAt: utc(record.cadenceAt) === null ? '' : iso(utc(record.cadenceAt)!) });
      else Object.assign(normalized, { driftPpm: record.driftPpm, calibrationErrorMs: record.calibrationErrorMs, offsetMs: record.offsetMs });
    } else if (['epoch','intervalSec','cadenceAt','previousEpoch','offsetMs','driftPpm','calibrationErrorMs'].some(k => Object.hasOwn(record, k))) {
      issues.add('invalid-revocation'); continue;
    }
    entries.push(normalized);
  }
  return { entries, issues: [...issues].sort() };
}
function ledger(source: string, cal: ControlRecord | null, restart: ControlRecord | null): Ledger {
  // Empty required fields cause the frozen contract to mark an absent ledger untrusted.
  return { source, epoch: restart?.epoch ?? '', previousEpoch: restart?.previousEpoch ?? null, startedAt: restart?.effectiveAt ?? '',
    effectiveAt: restart?.cadenceAt ?? '', intervalSec: restart?.intervalSec ?? NaN, calibratedAt: cal?.observedAt ?? '',
    offsetMs: cal?.offsetMs ?? NaN, calibrationErrorMs: cal?.calibrationErrorMs ?? NaN, driftPpm: cal?.driftPpm ?? NaN };
}
function grantHead(entries: ControlRecord[], metric: Metric) {
  entries.sort((a, b) => utc(b.issuedAt)! - utc(a.issuedAt)! || (a.id < b.id ? -1 : Number(a.id > b.id)));
  const top = entries[0];
  if (!top || !validGrant(top, metric)) return null;
  // The bridge erases custody and lineage. An unresolved tie on retained ledger fields has no unique projection.
  const projected = (record: ControlRecord) => record.kind === 'restart'
    ? [record.epoch, record.previousEpoch, record.effectiveAt, record.cadenceAt, record.intervalSec]
    : [record.epoch, record.observedAt, record.offsetMs, record.calibrationErrorMs, record.driftPpm];
  return entries.some(r => r.id === top.id && r.issuedAt === top.issuedAt &&
    (!validGrant(r, metric) || !isDeepStrictEqual(projected(r), projected(top)))) ? null : top;
}
export function frozenInput(input: Input): JInput {
  const { entries } = scan(input, true);
  const sources = {} as JInput['sources'];
  for (const m of metrics) {
    const source = profiles[m].source, list = entries.filter(x => x.source === source);
    sources[m] = ledger(source, grantHead(list.filter(x => x.kind === 'calibration'), m), grantHead(list.filter(x => x.kind === 'restart'), m));
  }
  return { decisionAt: input.decisionAt, receiver: input.receiver, slots: input.slots, packets: input.packets, sources };
}
export function resolve(input: Input) {
  const scanned = scan(input, false);
  const issues = new Set(scanned.issues);
  const sources = {} as JInput['sources'];
  const proofs = metrics.map(metric => {
    const source = profiles[metric].source, list = scanned.entries.filter(x => x.source === source);
    const cal = lineage(list.filter(x => x.kind === 'calibration')), restart = lineage(list.filter(x => x.kind === 'restart'));
    if (cal.issue) issues.add(source + '/calibration/' + cal.issue);
    if (restart.issue) issues.add(source + '/restart/' + restart.issue);
    if (cal.head && restart.head && cal.head.epoch !== restart.head.epoch) issues.add(source + '/epoch-mismatch');
    sources[metric] = ledger(source, cal.head, restart.head);
    return { metric, source, calibration: cal, restart };
  });
  const receiver = input.receiver, t = utc(input.decisionAt);
  // Do not change cadence origin when clipping the history to the active calibration.
  const base = { decisionAt: input.decisionAt, slots: input.slots, receiver, sources, packets: input.packets };
  // Keep packet identity and clock validation across the whole current epoch before truncating numeric history.
  const invalidStreams = new Set(issues.size ? [] : project(base).streams.filter(s => s.issues.length).map(s => s.metric));
  const packets = !issues.size && Array.isArray(input.packets) ? input.packets.filter(p => {
    const arrival = utc(p?.arrivedAt);
    if (arrival === null || arrival + 2 * receiver.uncertaintyMs > t!) return true;
    const proof = proofs.find(x => x.metric === p.metric);
    if (!proof || invalidStreams.has(p.metric) || p.source !== proof.source || p.epoch !== proof.restart.head!.epoch) return true;
    const c = proof.calibration.head!, observed = utc(p.observedAt);
    if (observed === null) return true;
    const center = observed - c.offsetMs!, error = c.calibrationErrorMs! + Math.ceil(Math.abs(center - utc(c.observedAt)!) * c.driftPpm! / 1e6);
    const low = center - error, high = center + error;
    if (low < utc(proof.restart.head!.effectiveAt)!) return true; // Frozen epoch check handles this.
    if (high < utc(proof.restart.head!.cadenceAt)!) return false;
    const effective = utc(c.effectiveAt)!;
    if (high < effective) return false;
    if (low < effective) issues.add(proof.source + '/calibration-boundary');
    return true;
  }) : input.packets;
  return { proofs, issues: [...issues].sort(), input: { decisionAt: input.decisionAt, slots: input.slots, receiver, sources, packets } };
}
export type Proofs = ReturnType<typeof resolve>['proofs'];
