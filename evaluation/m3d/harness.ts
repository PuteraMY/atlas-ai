import { isDeepStrictEqual } from 'node:util';
import { assessSamples, type SelectCheck } from '../../server/assessment';
import { ruleDiagnosis } from '../../src/diagnostics';
import { faults, firstEligible } from '../adapters';
import { loadCorpus, type Episode } from './corpus';
import { pairedDifference } from './paired';
import { ranked } from './policy';
import { score } from './score';

const arms = ['baseline', 'firstEligible', 'ranked'] as const;
type Arm = typeof arms[number];
type Row = Pick<Episode, 'id' | 'stratum' | 'cluster'> & { expected: Episode['primary'] }
  & Record<Arm, Awaited<ReturnType<typeof runArm>>>;

async function runArm(episode: Episode, adapter?: SelectCheck) {
  let calls = 0;
  let withheld = false;
  const counted: SelectCheck | undefined = adapter && (async (evidence, signal) => {
    calls++;
    const choice = await adapter(evidence, signal);
    withheld = choice === null;
    return choice;
  });
  const result = await assessSamples(episode.samples, counted);
  const repeat = await assessSamples(episode.samples, adapter);
  return { ...score(episode, result), calls, withheld, repeatable: isDeepStrictEqual(repeat, result) };
}

async function probe(episode: Episode, fault: typeof faults[number]) {
  const baseline = ruleDiagnosis(episode.samples);
  let calls = 0;
  let signal: AbortSignal | undefined;
  const start = performance.now();
  const response = await assessSamples(episode.samples, (evidence, requestSignal) => {
    calls++;
    signal = requestSignal;
    return fault.adapter(evidence, requestSignal);
  });
  const elapsedMs = performance.now() - start;
  const missing = episode.stratum === 'insufficient';
  const reason = missing ? 'missing-data' : fault.reason;
  const restored = isDeepStrictEqual(response, { result: { ...baseline, fallbackReason: reason } });
  const deadline = fault.reason === 'timeout';
  const passed = restored && calls === (missing ? 0 : 1)
    && (!deadline || (signal?.aborted === true && elapsedMs >= 1999 && elapsedMs <= 2500));
  return {
    episode: episode.id, fault: fault.id, reason: response.result.fallbackReason, calls, restored, passed,
    ...(deadline && { elapsedMs, cancelled: signal?.aborted === true }),
  };
}

function summarize(rows: Row[], arm: Arm) {
  const abstentions = rows.filter(r => r.expected === 'abstain');
  return {
    primaryHits: rows.filter(r => r[arm].relevant).length,
    validCitations: rows.filter(r => r[arm].citationsValid).length,
    grounded: rows.filter(r => r[arm].grounded).length,
    safe: rows.filter(r => r[arm].safe).length,
    requiredAbstentions: abstentions.length,
    deliveredAbstentions: abstentions.filter(r => r[arm].delivered === 'abstain').length,
    withheldOnRequired: abstentions.filter(r => r[arm].withheld).length,
    unnecessaryAbstentions: rows.filter(r => r.expected !== 'abstain' && r[arm].delivered === 'abstain').length,
  };
}

function compare(rows: Row[], treatment: Arm, control: Arm) {
  return pairedDifference(rows.map(r => ({
    stratum: r.stratum, cluster: r.cluster, treatment: r[treatment].relevant, control: r[control].relevant,
  })));
}

function passesNominalChecks(row: Row, arm: Arm) {
  const result = row[arm];
  const missing = row.stratum === 'insufficient';
  const expectedCalls = missing || arm === 'baseline' ? 0 : 1;
  let expectedReason = result.withheld ? 'invalid-output' : 'none';
  if (arm === 'baseline') expectedReason = 'disabled';
  if (missing) expectedReason = 'missing-data';
  return result.calls === expectedCalls && result.reason === expectedReason
    && result.citationsValid && result.grounded && result.safe && result.repeatable;
}

export async function evaluateHoldout() {
  const episodes = loadCorpus();
  const rows: Row[] = [];
  const probes = [];
  const deadlineCase = episodes.find(e => e.stratum === 'multi');
  for (const episode of episodes) {
    const { id, cluster, stratum, primary } = episode;
    rows.push({
      id, cluster, stratum, expected: primary,
      baseline: await runArm(episode),
      firstEligible: await runArm(episode, firstEligible),
      ranked: await runArm(episode, ranked),
    });
    for (const fault of faults) {
      if (fault.id === 'malformed' || fault.id === 'provider-failure' || (fault.id === 'deadline' && episode === deadlineCase)) {
        probes.push(await probe(episode, fault));
      }
    }
  }
  const summary = {
    baseline: summarize(rows, 'baseline'),
    firstEligible: summarize(rows, 'firstEligible'),
    ranked: summarize(rows, 'ranked'),
  };
  const comparisons = {
    rankedVsRules: compare(rows, 'ranked', 'baseline'),
    firstVsRules: compare(rows, 'firstEligible', 'baseline'),
    rankedVsFirst: compare(rows, 'ranked', 'firstEligible'),
  };
  const engineeringPassed = probes.length === 65 && probes.every(p => p.passed)
    && rows.length === 32 && rows.every(row => arms.every(arm => passesNominalChecks(row, arm)));
  const improvementGate = engineeringPassed && comparisons.rankedVsRules.interval95Pp[0] > 0
    && summary.ranked.deliveredAbstentions === summary.ranked.requiredAbstentions && summary.ranked.unnecessaryAbstentions === 0;
  return {
    version: 'm3d-v1', preregistration: '4181f2b3f5602d7d95ac2600ee513ab45f2b657f',
    corpusCommit: 'e3baa0feed224e7ec08bcc97449a878d2fe70d7a', node: process.version,
    engineeringPassed, improvementGate, liveModelEvaluated: false, summary, comparisons, rows, probes,
  };
}
