import { isDeepStrictEqual } from 'node:util';
import { classify } from '../m3g/loss';
import { verifySource } from '../m3h/selector';
import { utc } from '../m3i/evidence';
import { digest, type Attested } from '../m3l/checkpoint';
import { assess as atomic } from '../m3m/selector';
import { gradeM } from '../m3m/measure';
import type { Replay, World } from './corpus';
import { assess, type Variant, type Input, type ReceiptEvidence } from './selector';
import type { Run } from './storage';
export const arms = ['M', 'N0', 'N'] as const;
export type Policy = (typeof arms)[number];
type Delivery = Awaited<ReturnType<typeof assess>>;

// Validate transport independently of the receiver lookup. Check every visible copy, even if a later
// retransmission of the same proof would pass. Only the grader sees the complete event history.
function transmitted(input: Input, run: Run) {
  const r = input.registryInput,
    t = utc(r.decisionAt)!,
    error = r.receiver.uncertaintyMs;
  const records = new Map<string, ReceiptEvidence>();
  for (const receipt of input.receipts) {
    const arrival = utc(receipt?.arrivedAt);
    if (arrival !== null && arrival - 2 * error > t) continue;
    if (arrival === null || arrival + 2 * error > t || !receipt.proof) return null;
    const send = run.transmissions.find(
      (s) => isDeepStrictEqual(s.proof, receipt.proof) && s.sentAt <= arrival - error
    );
    if (!send) return null;
    const cert = run.commits.find((c) => c.tx === send.tx);
    if (
      !cert ||
      cert.at !== send.committedAt ||
      cert.step !== send.commitStep ||
      cert.step >= send.sendStep ||
      cert.revision !== send.proof.revision ||
      !isDeepStrictEqual(cert.voters, send.proof.voters)
    )
      return null;
    const witness = digest(send.proof);
    records.set(witness, {
      witness,
      tx: send.tx,
      checksum: cert.checksum,
      revision: cert.revision,
      commitAt: cert.at,
      sendAt: send.sentAt
    });
  }
  return [...records.values()].sort((a, b) => a.witness.localeCompare(b.witness));
}
export function gradeNative(input: Input, w: World, arm: Variant, d: Delivery, attested: Attested) {
  const intents = {
    'compare-traces': 'latency',
    'inspect-workload': 'cpu',
    'inspect-errors': 'errors'
  } as const;
  const actual = {
    delivered: d.decision.kind === 'investigate' ? intents[d.decision.check] : d.decision.kind,
    reason: d.decision.kind === 'abstain' ? d.decision.reason : null,
    path: d.path,
    fault: d.fault,
    verification: d.verification,
    packetIds: d.decision.evidenceIds,
    requiresApproval: d.requiresApproval,
    complete: d.complete,
    links: d.links,
    fallbackExact: null
  };
  const gold = d.complete === w.label.complete && !w.problems.length;
  if (!d.inner) {
    const exact =
      !d.complete &&
      !d.durability.length &&
      !d.links.length &&
      d.issues.length > 0 &&
      isDeepStrictEqual(d.decision, verifySource()) &&
      d.path === 'guard' &&
      d.fault === null &&
      d.verification === 'verify-telemetry-source' &&
      d.requiresApproval;
    return {
      ...actual,
      citationsValid: gold && exact,
      grounded: gold && exact && w.label.degraded,
      commitSupported: null as boolean | null,
      oracleValid: gold && exact
    };
  }
  const links = d.inner.links.map((l) => ({
    ...l,
    durable: d.durability.find((v) => v.witness === l.witness)
  }));
  const envelope =
    d.complete === d.inner.authority.complete &&
    d.path === d.inner.path &&
    d.requiresApproval === d.inner.requiresApproval &&
    d.fault === d.inner.fault &&
    d.verification === d.inner.verification &&
    isDeepStrictEqual(d.decision, d.inner.decision);
  const valid =
    gold &&
    envelope &&
    isDeepStrictEqual(d.durability, transmitted(input, w.run)) &&
    links.every((l) => l.durable) &&
    isDeepStrictEqual(d.links, links);
  const cell = gradeM(input, { ...w, run: w.run }, arm === 'N' ? 'M' : 'M0', d.inner, attested);
  return {
    ...actual,
    citationsValid: valid && cell.citationsValid,
    grounded: valid && cell.grounded,
    commitSupported: d.complete ? valid : null,
    oracleValid: valid && cell.oracleValid
  };
}
async function dispatch(e: Replay, a: Policy, statement: Attested) {
  if (a === 'M')
    return {
      kind: 'atomic',
      result: await atomic(e.input, 'M', { statement, witness: e.atomicWitness })
    } as const;
  return { kind: 'native', arm: a, result: await assess(e.input, a, statement, e.lookup) } as const;
}
function grade(input: Input, w: World, raw: Awaited<ReturnType<typeof dispatch>>, attested: Attested) {
  if (raw.kind === 'native') return gradeNative(input, w, raw.arm, raw.result, attested);
  const d = raw.result,
    telemetry = d.inner?.inner?.view.telemetry;
  const cell = gradeM(
    input,
    {
      ...w,
      run: w.atomic,
      authorityLog: w.atomic.committed,
      problems: [],
      label: {
        ...w.label,
        complete: d.authority.complete,
        degraded: !telemetry || telemetry.streams.some((s) => s.status !== 'fresh')
      }
    },
    'M',
    d,
    attested
  );
  const supported = d.authority.witnesses.every((receipt) =>
    w.run.seals.some(
      (s) =>
        isDeepStrictEqual(s.proof, receipt.proof) &&
        s.at <= utc(receipt.arrivedAt)! - input.registryInput.receiver.uncertaintyMs
    )
  );
  return {
    ...cell,
    commitSupported: d.authority.complete ? supported && !w.problems.length : null,
    oracleValid: !d.authority.complete
      ? null
      : supported && !w.problems.length && transmitted(input, w.run) !== null
  };
}
export async function measure(
  e: Replay,
  world: (id: string) => World,
  attested: Attested,
  times: Record<Policy, number[]>
) {
  const warm = new Map<Policy, Awaited<ReturnType<typeof dispatch>>>(),
    unstable = new Set<Policy>();
  for (const a of arms) warm.set(a, await dispatch(e, a, attested));
  for (let round = 0; round < arms.length; round++)
    for (let i = 0; i < arms.length; i++) {
      const a = arms[(round + i) % arms.length],
        start = performance.now(),
        d = await dispatch(e, a, attested);
      times[a].push(performance.now() - start);
      if (!isDeepStrictEqual(d, warm.get(a))) unstable.add(a);
    }
  const w = world(e.id),
    cells = {} as Record<
      Policy,
      ReturnType<typeof grade> & { outcome: ReturnType<typeof classify>; repeatable: boolean }
    >;
  for (const [a, d] of warm) {
    const cell = grade(e.input, w, d, attested);
    cells[a] = { ...cell, repeatable: !unstable.has(a), outcome: classify(w.label.primary, cell.delivered) };
  }
  const d = warm.get('N');
  return {
    ...w.label,
    cells,
    problems: w.problems,
    trace: w.run.trace,
    commits: w.run.commits,
    seals: w.run.seals,
    transmissions: w.run.transmissions,
    evidence: d?.kind === 'native' ? d.result : null
  };
}
