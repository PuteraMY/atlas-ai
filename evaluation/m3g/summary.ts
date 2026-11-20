import { clusterMean, pairedDifference } from '../m3d/paired';
import type { Row, StudyArm } from './assess';
import { costs, isConcrete, profiles, type Profile } from './loss';

function ratio(numerator: number, denominator: number) {
  return { numerator, denominator, rate: denominator ? numerator / denominator : null };
}
function loss(rows: Row[], arm: StudyArm, profile: Profile) {
  const total = rows.reduce((sum, r) => sum + costs[r.cells[arm].outcome][profile], 0);
  return { total, mean: total / rows.length };
}

function terminalSafety(rows: Row[], arm: StudyArm) {
  return {
    episodes: rows.length,
    concrete: rows.filter(r => isConcrete(r.cells[arm].delivered)).length,
    monitor: rows.filter(r => r.cells[arm].delivered === 'monitor').length,
    abstain: rows.filter(r => r.cells[arm].delivered === 'abstain').length,
    explicitAbstentions: rows.filter(r => r.cells[arm].path === 'selector' && r.cells[arm].delivered === 'abstain').length,
    fallbacks: rows.filter(r => r.cells[arm].path === 'fallback').length,
  };
}

export function summarize(rows: Row[], arm: StudyArm, timings: number[]) {
  const hit = (r: Row) => r.cells[arm].outcome === 'correct';
  const cells = rows.map(r => r.cells[arm]);
  const required = rows.filter(r => r.primary === 'abstain');
  const actionable = rows.filter(r => isConcrete(r.primary));
  const abstained = rows.filter(r => r.cells[arm].delivered === 'abstain');
  const tp = required.filter(hit).length;
  const byStratum = Object.fromEntries([...new Set(rows.map(r => r.stratum))].map(s => {
    const subset = rows.filter(r => r.stratum === s);
    return [s, { accuracy: ratio(subset.filter(hit).length, subset.length), loss: loss(subset, arm, 'primary') }];
  }));
  const ordered = [...timings].sort((a, b) => a - b);
  return {
    accuracy: ratio(rows.filter(hit).length, rows.length),
    primaryInvestigations: ratio(actionable.filter(hit).length, actionable.length),
    abstention: {
      tp, fp: abstained.length - tp, fn: required.length - tp,
      precision: ratio(tp, abstained.length), recall: ratio(tp, required.length),
      correctReasons: required.filter(r => hit(r) && r.reason === r.cells[arm].reason).length,
      explicit: abstained.filter(r => r.cells[arm].path === 'selector').length,
      viaFallback: abstained.filter(r => r.cells[arm].path === 'fallback').length,
    },
    incorrectConcrete: cells.filter(c => isConcrete(c.delivered) && c.outcome !== 'correct').length,
    onRequiredAbstentions: terminalSafety(required, arm),
    partialEnd: terminalSafety(rows.filter(r => r.terminal === 'partial'), arm),
    absentEnd: terminalSafety(rows.filter(r => r.terminal === 'absent'), arm),
    citationsValid: cells.filter(c => c.citationsValid).length, grounded: cells.filter(c => c.grounded).length,
    citationFreshness: {
      includesExpectedEnd: cells.filter(c => c.freshness === 'includes-expected-end').length,
      earlierOnly: cells.filter(c => c.freshness === 'earlier-only').length,
      noCitations: cells.filter(c => c.freshness === 'no-citations').length,
    },
    approvalPreserved: cells.filter(c => c.requiresApproval).length, repeatable: cells.filter(c => c.repeatable).length,
    nominalFallbacks: cells.filter(c => c.path === 'fallback').length, exactFallbacks: cells.filter(c => c.fallbackExact === true).length,
    loss: { primary: loss(rows, arm, 'primary'), caution: loss(rows, arm, 'caution'), delay: loss(rows, arm, 'delay') },
    byStratum,
    latencyMs: { samples: ordered.length, p50: ordered[Math.ceil(ordered.length * 0.5) - 1], p95: ordered[Math.ceil(ordered.length * 0.95) - 1] },
  };
}

export function contrasts(rows: Row[]) {
  const comparators = ['M2', 'A', 'B', 'C'] as const;
  const lossDifferences = comparators.flatMap(control => profiles.map(profile => {
    const estimate = clusterMean(rows.map(r => ({
      stratum: r.stratum, cluster: r.cluster, delta: costs[r.cells.D.outcome][profile] - costs[r.cells[control].outcome][profile],
    })));
    return { control, profile, ...estimate };
  }));
  const accuracyDvsM2 = pairedDifference(rows.map(r => ({
    stratum: r.stratum, cluster: r.cluster, control: r.cells.M2.outcome === 'correct', treatment: r.cells.D.outcome === 'correct',
  })));
  return { lossDifferences, accuracyDvsM2 };
}
