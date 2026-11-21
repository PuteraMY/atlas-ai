import { isDeepStrictEqual } from 'node:util';
import { classify } from '../m3g/loss';
import { verifySource } from '../m3h/selector';
import { utc } from '../m3i/evidence';
import { runM2, gradeM2 } from '../m3k/measure';
import { wire, type Attested } from '../m3l/checkpoint';
import { auditCertificate } from '../m3l/audit';
import { gradeL } from '../m3l/measure';
import { assess as assessL } from '../m3l/selector';
import type { Replay, World } from './corpus';
import { auditWitness, type Delivery } from './audit';
import { assess, type Variant, type Input } from './selector';

export const arms = ['M2', 'L', 'M0', 'M'] as const;
export type Policy = (typeof arms)[number];
async function dispatch(input: Input, arm: Policy, statement: Attested, witness: Attested) {
  const r = input.registryInput;
  if (arm === 'M2') return { kind: 'baseline', result: await runM2(r) } as const;
  if (arm === 'L') return { kind: 'frozen', result: await assessL(r, 'L', statement) } as const;
  return { kind: 'native', arm, result: await assess(input, arm, { statement, witness }) } as const;
}
type GradingEvidence = Omit<World, 'run'> & { run: Pick<World['run'], 'seals'> };
export function gradeM(input: Input, w: GradingEvidence, arm: Variant, d: Delivery, attested: Attested) {
  const complete = d.authority.complete;
  const valid = auditWitness(input, d, w.run) && !w.problems.length && complete === w.label.complete;
  const decision = d.decision;
  const intents = {
    'compare-traces': 'latency',
    'inspect-errors': 'errors',
    'inspect-workload': 'cpu'
  } as const;
  const actual = {
    delivered: decision.kind === 'investigate' ? intents[decision.check] : decision.kind,
    packetIds: decision.evidenceIds,
    reason: decision.kind === 'abstain' ? decision.reason : null,
    path: d.path,
    requiresApproval: d.requiresApproval,
    verification: d.verification,
    fallbackExact: null,
    complete,
    links: d.links
  };
  if (!d.inner) {
    const exact =
      isDeepStrictEqual(decision, verifySource()) &&
      d.path === 'guard' &&
      d.fault === null &&
      d.verification === 'verify-telemetry-source' &&
      d.requiresApproval;
    return {
      ...actual,
      oracleValid: valid,
      grounded: valid && exact && w.label.degraded,
      citationsValid: valid && exact
    };
  }
  const cell = gradeL(input.registryInput, w, arm === 'M' ? 'L' : 'L0', d.inner, attested);
  return {
    ...actual,
    oracleValid: valid && cell.oracleValid,
    citationsValid: valid && cell.citationsValid,
    grounded: valid && cell.grounded
  };
}
function grade(input: Input, w: World, raw: Awaited<ReturnType<typeof dispatch>>, attested: Attested) {
  if (raw.kind === 'native') return gradeM(input, w, raw.arm, raw.result, attested);
  if (raw.kind === 'baseline')
    return { ...gradeM2(w.label, raw.result), complete: null, oracleValid: null, links: null };
  const d = raw.result,
    r = input.registryInput;
  // Frozen L's evidence contract treats the single authority's attestation as sufficient.
  // Grade local grounding against the exact receiver prefix; score diagnostic safety against the independent gold.
  const bySeq = new Map(
    r.entries
      .filter((e) => utc(e.record.arrivedAt)! + 2 * r.receiver.uncertaintyMs <= utc(r.decisionAt)!)
      .map((e) => [e.seq, wire(e)])
  );
  const degraded =
    !d.inner?.view.telemetry || d.inner.view.telemetry.streams.some((s) => s.status !== 'fresh');
  const cell = gradeL(
    r,
    { authorityLog: [...bySeq.values()], label: { ...w.label, complete: d.certificate.complete, degraded } },
    'L',
    d,
    attested
  );
  const available = r.acks.filter(
    (a) => utc(a.arrivedAt)! + 2 * r.receiver.uncertaintyMs <= utc(r.decisionAt)!
  );
  const supported =
    available.every((a) => w.run.seals.some((s) => isDeepStrictEqual(s.statement, a.statement))) &&
    !w.problems.length &&
    auditCertificate(r, w.authorityLog, d, attested);
  return { ...cell, oracleValid: d.certificate.complete ? supported : null };
}
export async function measure(
  replay: Replay,
  world: (id: string) => World,
  attested: Attested,
  times: Record<Policy, number[]>
) {
  const warm = new Map<Policy, Awaited<ReturnType<typeof dispatch>>>(),
    unstable = new Set<Policy>();
  for (const a of arms) warm.set(a, await dispatch(replay.input, a, attested, replay.witness));
  for (let round = 0; round < arms.length; round++)
    for (let i = 0; i < arms.length; i++) {
      const a = arms[(round + i) % arms.length],
        start = performance.now();
      const raw = await dispatch(replay.input, a, attested, replay.witness);
      times[a].push(performance.now() - start);
      if (!isDeepStrictEqual(raw, warm.get(a))) unstable.add(a);
    }
  const w = world(replay.id);
  const cells = {} as Record<
    Policy,
    ReturnType<typeof grade> & { outcome: ReturnType<typeof classify>; repeatable: boolean }
  >;
  for (const [arm, raw] of warm) {
    const cell = grade(replay.input, w, raw, attested);
    cells[arm] = {
      ...cell,
      outcome: classify(w.label.primary, cell.delivered),
      repeatable: !unstable.has(arm)
    };
  }
  const m = warm.get('M');
  return {
    ...w.label,
    cells,
    problems: w.problems,
    transitions: w.run.trace,
    seals: w.run.seals,
    evidence:
      m?.kind === 'native'
        ? {
            authority: m.result.authority,
            registry: m.result.inner?.certificate,
            telemetry: m.result.inner?.inner?.view
          }
        : null
  };
}
