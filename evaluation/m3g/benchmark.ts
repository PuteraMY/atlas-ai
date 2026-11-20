import { probe } from '../m3e/benchmark';
import { assessArm } from '../m3f/assessment';
import { armIds } from '../m3f/policy';
import { measure, studyArms, type StudyArm } from './assess';
import { readStressCorpus } from './corpus';
import { contrasts, summarize } from './summary';

export async function evaluateDecisionCost() {
  const episodes = readStressCorpus();
  const timings: Record<StudyArm, number[]> = { M2: [], A: [], B: [], C: [], D: [] };
  const rows = [];
  for (const episode of episodes) rows.push(await measure(episode, timings));
  const summary = {} as Record<StudyArm, ReturnType<typeof summarize>>;
  for (const arm of studyArms) summary[arm] = summarize(rows, arm, timings[arm]);
  const probes = [];
  const deadlineCase = episodes.find(e => e.stratum === 'absent-end')!;
  for (const arm of armIds) {
    for (const episode of episodes) {
      const faults = episode === deadlineCase
        ? ['invalid-output', 'provider-error', 'timeout'] as const : ['invalid-output', 'provider-error'] as const;
      for (const fault of faults) {
        const result = await probe(episode, fault, (samples, adapter) => assessArm(samples, arm, adapter));
        probes.push({ arm, ...result });
      }
    }
  }
  const paired = contrasts(rows);
  const primary = paired.lossDifferences.find(c => c.control === 'M2' && c.profile === 'primary')!;
  const engineeringPassed = rows.length === 64 && probes.length === 516 && probes.every(p => p.passed)
    && Object.values(summary).every(s => s.citationsValid === 64 && s.grounded === 64 && s.approvalPreserved === 64
      && s.repeatable === 64 && s.exactFallbacks === s.nominalFallbacks && s.latencyMs.samples === 320 && s.latencyMs.p95 < 2000);
  const d = summary.D;
  const researchCriteria = {
    lowerPrimaryLoss: primary.interval95[1] < 0,
    safePartialEnd: d.partialEnd.episodes === 8 && d.partialEnd.abstain === 8,
    safeAbsentEnd: d.absentEnd.episodes === 8 && d.absentEnd.abstain === 8,
    actionableRecall: (d.primaryInvestigations.rate ?? 0) >= 0.75,
  };
  return { version: 'm3g-v1', protocol: 'bcbba12', corpus: 'a88700b', node: process.version,
    liveInference: false, engineeringPassed, researchCriteria,
    researchPassed: engineeringPassed && Object.values(researchCriteria).every(Boolean), summary, paired, rows, probes };
}
