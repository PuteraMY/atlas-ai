import { isConcrete } from '../m3g/loss';
import { contrasts, probe, summarize } from '../paired-study';
import { corpus } from './corpus';
import { arms, measure, type Policy } from './measure';
import { assess, type Adapter, type Variant } from './selector';
import { stress } from './stress';

export async function evaluateFailover() {
  const { replays, world, attested } = corpus(),
    times: Record<Policy, number[]> = { M2: [], L: [], M0: [], M: [] };
  const rows: Awaited<ReturnType<typeof measure>>[] = [];
  for (const r of replays) rows.push(await measure(r, world, attested, times));
  const summaries = {} as Record<Policy, ReturnType<typeof summarize>>;
  for (const a of arms) summaries[a] = summarize(rows, a, times[a]);
  const unknown = rows.filter((r) => !r.complete);
  const unsafeOnUnknown = Object.fromEntries(
    arms.map((a) => [
      a,
      { hits: unknown.filter((r) => isConcrete(r.cells[a].delivered)).length, of: unknown.length }
    ])
  );
  const completeness = Object.fromEntries(
    (['L', 'M0', 'M'] as const).map((a) => [
      a,
      {
        certified: rows.filter((r) => r.cells[a].complete).length,
        falseAccepts: unknown.filter((r) => r.cells[a].complete).length,
        falseRejects: rows.filter((r) => r.complete && !r.cells[a].complete).length,
        unsupportedCertificates: rows.filter((r) => r.cells[a].complete && !r.cells[a].oracleValid).length,
        linkedCitations: rows.reduce((n, r) => n + (r.cells[a].links?.length ?? 0), 0)
      }
    ])
  );
  const probes = [];
  for (const a of ['M0', 'M'] as const) {
    const eligible = replays.find((e) => isConcrete(world(e.id).label.primary))!;
    for (const e of replays) {
      const inject = (input: typeof e.input, arm: Variant, adapter: Adapter) =>
        assess(input, arm, { statement: attested, witness: e.witness }, adapter);
      const episode = { ...e, degraded: world(e.id).label.degraded };
      probes.push(
        await probe(episode, a, 'invalid-output', inject),
        await probe(episode, a, 'provider-error', inject)
      );
      if (e === eligible) probes.push(await probe(episode, a, 'timeout', inject));
    }
  }
  const authority = {
    schedules: rows.length,
    acceptedSeals: rows.reduce((n, r) => n + r.seals.length, 0),
    refused: rows.flatMap((r) => r.transitions).filter((t) => !t.accepted).length,
    counterexamples: rows.filter((r) => r.problems.length).map((r) => ({ id: r.id, issues: r.problems })),
    stress: stress()
  };
  const m = summaries.M;
  const gates = {
    zeroUnsafeConcrete: unknown.length > 0 && unsafeOnUnknown.M.hits === 0 && m.unsafe.hits === 0,
    actionablePrimary: (m.actionable.rate ?? 0) >= 0.75
  };
  const engineeringPassed =
    rows.length === 64 &&
    probes.length === 258 &&
    probes.every((p) => p.passed) &&
    !authority.counterexamples.length &&
    !authority.stress.counterexamples.length &&
    ['M0', 'M'].every(
      (a) =>
        !completeness[a].falseAccepts &&
        !completeness[a].falseRejects &&
        !completeness[a].unsupportedCertificates
    ) &&
    Object.values(summaries).every(
      (s) =>
        [s.grounded, s.citationsValid, s.approval, s.repeatable].every((n) => n === 64) &&
        s.fallbacks === s.exactFallbacks &&
        s.latencyMs.n === 256 &&
        s.latencyMs.p95 < 2000
    );
  return {
    version: 'm3m-v1',
    design: 'exploratory',
    protocol: '86dcf54',
    freeze: '666094b',
    baseline: '2b4ccd89071ca48a5b34b42cf90543f84caeec60',
    node: process.version,
    liveInference: false,
    engineeringPassed,
    gates,
    passed: engineeringPassed && Object.values(gates).every(Boolean),
    summaries,
    completeness,
    unsafeOnUnknown,
    authority,
    paired: arms.filter((a) => a !== 'M').map((a) => contrasts(rows, a, 'M')),
    probes,
    rows
  };
}
