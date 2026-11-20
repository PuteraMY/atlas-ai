import { isDeepStrictEqual } from 'node:util';
import { assessSamples } from '../../server/assessment';
import { ruleDiagnosis } from '../../src/diagnostics';
import type { Signal } from '../../src/engine';
import { grade } from '../m3e/benchmark';
import { assessArm, audit } from '../m3f/assessment';
import { armIds, arms, project, type Arm } from '../m3f/policy';
import type { StressEpisode } from './corpus';
import { classify, deliveredIntent } from './loss';

export type StudyArm = Arm | 'M2';
export const studyArms: StudyArm[] = ['M2', ...armIds];

// This signature keeps schedule, metadata and labels out of both policy entry points.
export function dispatch(samples: Signal[], arm: StudyArm) {
  return arm === 'M2' ? assessSamples(samples) : assessArm(samples, arm);
}
type Response = Awaited<ReturnType<typeof dispatch>>;

export function evaluateDelivery(episode: StressEpisode, arm: StudyArm, response: Response) {
  const scored = grade(episode, response, (samples, decision) =>
    arm !== 'M2' ? audit(project(samples, arm), arms[arm].abstain, decision) : { grounded: false, citationsValid: false });
  const delivered = deliveredIntent(scored.delivered);
  const path = 'mode' in response ? response.mode === 'fallback' ? 'fallback' : 'selector' : 'direct';
  const fallback = 'mode' in response && response.mode === 'fallback' ? response : undefined;
  const baseline = fallback?.baseline ?? ('result' in response ? response.result : undefined);
  const expectedBaseline = fallback && ruleDiagnosis(episode.samples);
  const fallbackExact = fallback ? isDeepStrictEqual(fallback.baseline, expectedBaseline)
    && JSON.stringify(fallback.baseline) === JSON.stringify(expectedBaseline) : null;
  const freshness = !scored.evidenceIds.length ? 'no-citations'
    : scored.evidenceIds.some(id => id.endsWith(`:${episode.expectedAt}`)) ? 'includes-expected-end' : 'earlier-only';
  const reason = delivered !== 'abstain' ? null
    : baseline?.fallbackReason === 'missing-data' ? 'insufficient' : scored.reason;
  const approval = 'mode' in response && response.mode === 'history' ? response.requiresApproval : baseline?.diagnosis.requiresApproval;
  return {
    delivered, outcome: classify(episode.primary, delivered), path, reason,
    fallbackReason: fallback?.reason ?? null, baselineReason: baseline?.fallbackReason ?? null, fallbackExact,
    freshness, requiresApproval: approval === true, citationsValid: scored.citationsValid, grounded: scored.grounded,
    evidenceIds: scored.evidenceIds,
  };
}

export async function measure(episode: StressEpisode, timings: Record<StudyArm, number[]>) {
  const cells = {} as Record<StudyArm, ReturnType<typeof evaluateDelivery> & { repeatable: boolean }>;
  const warm = new Map<StudyArm, Response>();
  for (const arm of studyArms) {
    const response = await dispatch(episode.samples, arm);
    warm.set(arm, response);
    cells[arm] = { ...evaluateDelivery(episode, arm, response), repeatable: true };
  }
  for (let round = 0; round < studyArms.length; round++) {
    for (let i = 0; i < studyArms.length; i++) {
      const arm = studyArms[(round + i) % studyArms.length];
      const start = performance.now();
      const response = await dispatch(episode.samples, arm);
      timings[arm].push(performance.now() - start);
      if (!isDeepStrictEqual(warm.get(arm), response)) cells[arm].repeatable = false;
    }
  }
  const { id, stratum, cluster, primary, reason, expectedAt } = episode;
  const last = episode.samples.at(-1);
  const lastAt = last?.time ?? null;
  const terminal = lastAt !== expectedAt ? 'absent'
    : last && [last.cpu, last.latency, last.errors].every(Number.isFinite) ? 'complete' : 'partial';
  return { id, stratum, cluster, primary, reason, expectedAt, lastAt, terminal, cells };
}
export type Row = Awaited<ReturnType<typeof measure>>;
