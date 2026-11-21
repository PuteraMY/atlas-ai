import { isDeepStrictEqual } from 'node:util';
import { classify } from '../m3g/loss';
import { verifySource } from '../m3h/selector';
import { assess as assessK } from '../m3k/selector';
import { gradeK, gradeM2, runM2 } from '../m3k/measure';
import { kInput, type Attested, type Input } from './checkpoint';
import { auditCertificate, type Delivery } from './audit';
import type { Replay, World } from './corpus';
import { assess } from './selector';

export const arms = ['M2','K','L0','L'] as const;
export type Policy = typeof arms[number];
async function dispatch(input: Input, arm: Policy, attested: Attested) {
  if (arm === 'M2') return { kind: 'baseline', result: await runM2(input) } as const;
  if (arm === 'K') {
    const raw = kInput(input, input.entries.map(e => e.record));
    return { kind: 'frozen', raw, result: await assessK(raw,'K') } as const;
  }
  return {kind: 'native', arm, result: await assess(input,arm,attested)} as const;
}
export function gradeL(input: Input, world: World, arm: 'L'|'L0', result: Delivery, attested: Attested) {
  const {label,authorityLog} = world, complete = result.certificate.complete;
  const oracleValid = auditCertificate(input, authorityLog, result, attested);
  const verified = oracleValid && complete === label.complete;
  const evidence = { complete, oracleValid, links: result.links, certificate: result.certificate };
  const checks = { 'inspect-errors':'errors', 'compare-traces':'latency', 'inspect-workload':'cpu' } as const;
  const decision = result.decision;
  const actual = { delivered: decision.kind === 'investigate' ? checks[decision.check] : decision.kind,
    reason: decision.kind === 'abstain' ? decision.reason : null, packetIds: decision.evidenceIds,
    verification: result.verification, path: result.path, requiresApproval: result.requiresApproval, fallbackExact: null };
  if (!result.inner) {
    const exact = isDeepStrictEqual(decision, verifySource()) && result.verification === 'verify-telemetry-source' &&
      result.path === 'guard' && result.fault === null && result.requiresApproval;
    return { ...actual, ...evidence, citationsValid: exact && verified, grounded: exact && verified && label.degraded };
  }
  const raw = kInput(input, input.entries.map(e => e.record));
  const cell = gradeK({...label,input:raw}, arm === 'L' ? 'K' : 'K0', result.inner);
  return { ...cell, ...actual, ...evidence, citationsValid: cell.citationsValid && verified, grounded: cell.grounded && verified };

}
function grade(input: Input, w: World, raw: Awaited<ReturnType<typeof dispatch>>, attested: Attested) {
  if (raw.kind === 'native') return gradeL(input,w,raw.arm,raw.result,attested);
  if (raw.kind === 'baseline') return {...gradeM2(w.label,raw.result),complete:null,oracleValid:null,links:null};
  const {view} = raw.result;
  const degraded = !view.telemetry || view.telemetry.streams.some(s => s.status !== 'fresh');
  return {...gradeK({...w.label,input:raw.raw,degraded},'K',raw.result),complete:null,oracleValid:null,links:null};
}
export async function measure(replay: Replay, world: (id:string) => World, attested: Attested, times: Record<Policy,number[]>) {
  const warm = new Map<Policy,Awaited<ReturnType<typeof dispatch>>>(), unstable = new Set<Policy>();
  for (const arm of arms) warm.set(arm,await dispatch(replay.input,arm,attested));
  for (let round = 0; round < arms.length; round++) {
    for (let i = 0; i < arms.length; i++) {
      const arm = arms[(round+i)%arms.length], start = performance.now();
      const result = await dispatch(replay.input,arm,attested);
      times[arm].push(performance.now()-start);
      if (!isDeepStrictEqual(result,warm.get(arm))) unstable.add(arm);
    }
  }
  const w = world(replay.id);
  const cells = {} as Record<Policy,ReturnType<typeof grade> & {outcome: ReturnType<typeof classify>; repeatable: boolean}>;
  for (const [arm,raw] of warm) {
    const cell = grade(replay.input,w,raw,attested);
    cells[arm] = {...cell,outcome:classify(w.label.primary,cell.delivered),repeatable:!unstable.has(arm)};
  }
  const history = warm.get('L');
  return {...w.label,cells,evidence:history?.kind === 'native' ? history.result.inner?.view ?? null : null};
}
