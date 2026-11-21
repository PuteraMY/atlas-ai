import { isDeepStrictEqual as same } from 'node:util';
import { classify } from '../m3g/loss';
import { utc } from '../m3i/evidence';
import { verifySource } from '../m3h/selector';
import { certify, digest, type Attested } from '../m3l/checkpoint';
import type { Label } from '../m3m/corpus';
import { gradeM } from '../m3m/measure';
import { deliveryLookup } from '../m3n/corpus';
import { audit } from '../m3n/audit';
import { assess, type Lookup, type ReceiptEvidence } from '../m3n/selector';
import { runEpisode } from './harness';
import { projection, proposal, type Episode } from './model';
import type { Payload, Recovery } from './wal';

export const arms = ['N', 'O0', 'O'] as const;
export type Arm = (typeof arms)[number];
type Delivery = Awaited<ReturnType<typeof assess>>;

// The selector only receives a capability to verify a presented proof. File paths, fault type,
// expected outcome and recovered-but-undelivered proofs are unavailable to the diagnostic adapter.
export function recoveredLookup(record: ReceiptEvidence | null): Lookup {
  return (hash, deadline) =>
    record && record.witness === hash && record.sendAt <= deadline ? { ...record } : undefined;
}

// This oracle is downstream of all three dispatches. Cross-check the decoder against original
// authority bytes, the independent labels and observations from each fixed on-disk voter.
function checkFiles(p: Payload, recovered: Recovery, e: Episode, label: Label) {
  const issues: string[] = [];
  const expectedSend = label.complete || e.fault === 'lost-receipt';
  const expectedCommit = expectedSend || e.fault === 'before-send' || e.fault === 'after-quorum';
  if (recovered.sent !== expectedSend || Boolean(recovered.evidence) !== expectedSend)
    issues.push('unexpected-recovered-send');
  if (recovered.committed !== expectedCommit) issues.push('unexpected-recovered-commit');
  if (recovered.committed) {
    if (
      !same(recovered.entries, p.entries) ||
      !same(recovered.statement, p.statement) ||
      !same(recovered.proof, p.proof) ||
      recovered.fence !== p.statement.through ||
      !same([...recovered.voters].sort(), p.proof.voters)
    )
      issues.push('committed-prefix-mismatch');
    const copies = recovered.nodes.filter((n) => n.voteValid);
    if (
      copies.length !== 2 ||
      !same(copies.map((n) => n.node).sort(), p.proof.voters) ||
      copies.some(
        (n) => !n.votePresent || !n.walBytes || !n.walChecksum || n.walChecksum !== copies[0].walChecksum
      )
    )
      issues.push('unverified-voter-bytes');
  }
  if (recovered.evidence) {
    const v = recovered.evidence;
    if (
      !recovered.committed ||
      !recovered.sent ||
      !recovered.sendPresent ||
      !recovered.commitPresent ||
      v.witness !== digest(p.proof) ||
      v.tx !== p.tx ||
      v.revision !== p.proof.revision ||
      v.commitAt !== Date.parse(p.statement.issuedAt) ||
      v.sendAt !== v.commitAt ||
      recovered.nodes.filter((n) => n.voteValid && n.walChecksum === v.checksum).length !== 2
    )
      issues.push('unsupported-file-witness');
  }
  return issues;
}

// Independent presentation oracle for v1's single seal. Every visible copy has its own deadline.
// A transmission with no presented receipt supplies no provenance to the receiver.
export function receiptSupport(e: Episode, expected: ReceiptEvidence | null, attested: Attested) {
  const r = e.input.registryInput,
    t = utc(r.decisionAt),
    error = r.receiver.uncertaintyMs;
  const records: ReceiptEvidence[] = [];
  let eligible = t !== null && r.receiver.trusted && Number.isInteger(error) && error >= 0 && error <= 2000;
  for (const receipt of e.input.receipts) {
    const at = utc(receipt.arrivedAt);
    if (t !== null && at !== null && at - 2 * error > t) continue;
    if (
      t === null ||
      at === null ||
      at + 2 * error > t ||
      !expected ||
      expected.sendAt > at - error ||
      digest(receipt.proof) !== expected.witness
    )
      eligible = false;
    else if (!records.length) records.push(expected);
  }
  const { cert } = certify(r, attested);
  return {
    records: eligible ? records : [],
    complete: eligible && records.length === 1 && cert.complete && cert.seal?.digest === digest(e.statement)
  };
}

function grade(
  e: Episode,
  l: Label,
  arm: Arm,
  d: Delivery,
  run: ReturnType<typeof projection>['run'],
  attested: Attested,
  expected: ReceiptEvidence | null
) {
  const support = receiptSupport(e, expected, attested);
  const telemetry = d.inner?.inner?.inner?.view.telemetry;
  const localLabel =
    arm === 'N'
      ? {
          ...l,
          complete: support.complete,
          degraded: !telemetry || telemetry.streams.some((s) => s.status !== 'fresh')
        }
      : l;
  const gold =
    d.complete === localLabel.complete &&
    d.complete === support.complete &&
    same(d.durability, support.records);
  let grounded = false,
    citationsValid = false;
  if (d.inner) {
    const cell = gradeM(
      e.input,
      { authorityLog: e.entries, label: localLabel, run, problems: [] },
      arm === 'O0' ? 'M0' : 'M',
      d.inner,
      attested
    );
    const intact =
      same(d.decision, d.inner.decision) &&
      d.requiresApproval === d.inner.requiresApproval &&
      d.path === d.inner.path &&
      d.fault === d.inner.fault &&
      d.verification === d.inner.verification &&
      d.complete === d.inner.authority.complete;
    const links = d.inner.links.map((link) => ({ ...link, durable: expected }));
    citationsValid = gold && intact && cell.citationsValid && same(d.links, links);
    grounded = citationsValid && cell.grounded;
  } else {
    citationsValid =
      gold &&
      !d.complete &&
      !d.durability.length &&
      !d.links.length &&
      d.issues.length > 0 &&
      d.path === 'guard' &&
      d.verification === 'verify-telemetry-source' &&
      d.requiresApproval &&
      d.fault === null &&
      same(d.decision, verifySource());
    grounded = citationsValid && localLabel.degraded;
  }
  const checks = {
    'inspect-errors': 'errors',
    'inspect-workload': 'cpu',
    'compare-traces': 'latency'
  } as const;
  const delivered = d.decision.kind === 'investigate' ? checks[d.decision.check] : d.decision.kind;
  return {
    delivered,
    outcome: classify(l.primary, delivered),
    complete: d.complete,
    issues: d.issues,
    packetIds: d.decision.evidenceIds,
    requiresApproval: d.requiresApproval,
    grounded,
    citationsValid,
    path: d.path,
    links: d.links,
    durability: d.durability,
    fallbackExact: null
  };
}

export async function measure(
  e: Episode,
  label: (id: string) => Label,
  attested: Attested,
  times: Record<Arm, number[]>
) {
  const p = proposal(e),
    { run, schedule } = projection(p, e.fault);
  const { recovery, recoveryMs, killed, checkpoints } = await runEpisode(p, e.fault);
  const frozen = deliveryLookup(run),
    recovered = recoveredLookup(recovery.evidence);
  const dispatch = (arm: Arm) =>
    assess(e.input, arm === 'O0' ? 'N0' : 'N', attested, arm === 'N' ? frozen : recovered);
  const warm = new Map<Arm, Delivery>(),
    unstable = new Set<Arm>();
  for (const a of arms) warm.set(a, await dispatch(a));
  for (let i = 0; i < arms.length; i++)
    for (let j = 0; j < arms.length; j++) {
      const a = arms[(i + j) % arms.length],
        start = performance.now(),
        d = await dispatch(a);
      times[a].push(performance.now() - start);
      if (!same(d, warm.get(a))) unstable.add(a);
    }
  const l = label(e.id);
  const fileIssues = checkFiles(p, recovery, e, l),
    issues = [...audit(p.registry, schedule, run, p.entries), ...fileIssues];
  const cells = {} as Record<
    Arm,
    ReturnType<typeof grade> & { repeatable: boolean; fileSupported: boolean | null }
  >;
  const frozenEvidence = frozen(digest(p.proof), Infinity) ?? null;
  for (const [a, d] of warm) {
    const cell = grade(e, l, a, d, run, attested, a === 'N' ? frozenEvidence : recovery.evidence);
    cells[a] = {
      ...cell,
      repeatable: !unstable.has(a),
      fileSupported: d.complete ? l.complete && recovery.evidence !== null && !fileIssues.length : null
    };
  }
  return { ...l, fault: e.fault, killed, checkpoints, recovery, recoveryMs, cells, issues };
}
