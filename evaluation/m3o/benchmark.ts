import { release } from 'node:os';
import { isConcrete } from '../m3g/loss';
import { contrasts, summarize } from '../paired-study';
import { corpus } from './corpus';
import { walFilesystem } from './harness';
import { arms, measure, type Arm } from './measure';

export async function evaluateWal() {
  const { episodes, label, attested } = corpus();
  const rows: Awaited<ReturnType<typeof measure>>[] = [],
    times: Record<Arm, number[]> = { N: [], O0: [], O: [] };
  for (const e of episodes) rows.push(await measure(e, label, attested, times));
  const summaries = {} as Record<Arm, ReturnType<typeof summarize>>;
  const unknown = rows.filter((r) => !r.complete);
  const verifiedActionable = rows.filter((r) => r.complete && isConcrete(r.primary));
  const completeness = Object.fromEntries(
    arms.map((a) => {
      summaries[a] = summarize(rows, a, times[a]);
      return [
        a,
        {
          correctVerifiedPrimary: verifiedActionable.filter((r) => r.cells[a].outcome === 'correct').length,
          verifiedActionable: verifiedActionable.length,
          certified: rows.filter((r) => r.cells[a].complete).length,
          falseAccepts: unknown.filter((r) => r.cells[a].complete).length,
          falseRejects: rows.filter((r) => r.complete && !r.cells[a].complete).length,
          unsafeOnUnknown: unknown.filter((r) => isConcrete(r.cells[a].delivered)).length,
          unknown: unknown.length,
          unsupported: rows.filter((r) => r.cells[a].fileSupported === false).length,
          linkedCitations: rows.reduce((n, r) => n + r.cells[a].links.length, 0)
        }
      ];
    })
  );
  const counterexamples = rows.flatMap((r) => {
    const issues = [...r.issues];
    for (const a of ['O0', 'O'] as const) {
      const cell = r.cells[a];
      if (cell.complete !== r.complete) issues.push(a + '-incorrect-certification');
      if (cell.fileSupported === false) issues.push(a + '-unsupported-certificate');
      if ((!r.complete || r.degraded) && isConcrete(cell.delivered)) issues.push(a + '-unsafe-investigation');
      if (!cell.citationsValid || !cell.grounded || !cell.repeatable || !cell.requiresApproval)
        issues.push(a + '-invalid-decision-evidence');
    }
    return issues.length
      ? [
          {
            id: r.id,
            fault: r.fault,
            issues,
            checks: r.checkpoints,
            decisions: { snapshot: r.cells.O0, history: r.cells.O }
          }
        ]
      : [];
  });
  const sorted = rows.map((r) => r.recoveryMs).sort((a, b) => a - b);
  const recovery = {
    n: rows.length,
    killed: rows.filter((r) => r.killed).length,
    committed: rows.filter((r) => r.recovery.committed).length,
    sent: rows.filter((r) => r.recovery.sent).length,
    verifiedAtReceiver: completeness.O.certified,
    p50Ms: sorted[Math.ceil(sorted.length * 0.5) - 1],
    p95Ms: sorted[Math.ceil(sorted.length * 0.95) - 1]
  };
  const gates = {
    zeroUnsafe: unknown.length > 0 && !completeness.O.unsafeOnUnknown && !summaries.O.unsafe.hits,
    actionablePrimary:
      verifiedActionable.length > 0 &&
      completeness.O.correctVerifiedPrimary / verifiedActionable.length >= 0.75
  };
  const engineeringPassed =
    rows.length === 32 &&
    !counterexamples.length &&
    ['O0', 'O'].every(
      (a) => !completeness[a].falseAccepts && !completeness[a].falseRejects && !completeness[a].unsupported
    ) &&
    arms.every(
      (a) =>
        [
          summaries[a].grounded,
          summaries[a].citationsValid,
          summaries[a].approval,
          summaries[a].repeatable
        ].every((n) => n === rows.length) && summaries[a].latencyMs.n === 96
    );
  return {
    version: 'm3o-v1',
    design: 'exploratory',
    baseline: 'b05fc7838f505c18789229f67a4ac6ae6b1b5b52',
    protocol: '47f9b76',
    freeze: 'b10cd65',
    holdoutManifest: '57a3dc96f96e2f0e1d6cf733202ffbf80795aa64ca208cd2fbc5fab9c51becd8',
    environment: {
      node: process.version,
      platform: process.platform,
      release: release(),
      arch: process.arch,
      filesystemMagic: walFilesystem()
    },
    gates,
    engineeringPassed,
    passed: engineeringPassed && Object.values(gates).every(Boolean),
    recovery,
    summaries,
    completeness,
    paired: [contrasts(rows, 'N', 'O'), contrasts(rows, 'O0', 'O')],
    counterexamples,
    baselineCounterexamples: rows
      .filter((r) => r.cells.N.fileSupported === false)
      .map((r) => ({ id: r.id, fault: r.fault, decision: r.cells.N.delivered })),
    rows
  };
}
