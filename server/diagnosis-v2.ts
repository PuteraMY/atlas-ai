import type { DiagnosisResponse } from '../src/diagnosis-contract';
import type { Evidence } from '../src/diagnostics';
import { generateTelemetry, incidentThresholds } from '../src/engine';

export const diagnosisV2MediaType = 'application/vnd.atlas.diagnosis.v2+json';
export type DiagnosisV2 = DiagnosisResponse & {
  contractVersion: 2;
  status: { source: 'synthetic-replay'; inference: 'disabled' | 'selection-accepted' | 'fallback'; requiresApproval: true };
  explanation: {
    method: 'inclusive-thresholds'; observations: {
      evidenceId: string; metric: Evidence['metric']; threshold: number; unit: Evidence['unit'];
      breached: boolean; firstObservedBreach: Evidence | null;
    }[];
  };
  uncertainty: { causalAttribution: 'unverified'; confidence: null; reason: string };
  prediction: { status: 'unavailable'; reason: 'no-qualified-predictor'; horizon: null; value: null };
};

export function diagnosisV2(response: DiagnosisResponse): DiagnosisV2 {
  const { diagnosis, evidence, fallbackReason } = response.result;
  const samples = generateTelemetry(response.scenario);
  const observations = evidence.map(({ id, metric, unit, value, source }) => {
    const threshold = incidentThresholds[metric];
    const first = samples.find(sample => sample[metric] >= threshold);
    return {
      evidenceId: id, metric, threshold, unit, breached: value >= threshold,
      firstObservedBreach: first ? { id: `synthetic:${metric}:${first.time}`, source, metric, value: first[metric], unit, observedAt: first.time } : null,
    };
  });
  return {
    ...response, contractVersion: 2,
    status: { source: 'synthetic-replay', inference: response.selection ? 'selection-accepted' : fallbackReason === 'disabled' ? 'disabled' : 'fallback', requiresApproval: diagnosis.requiresApproval },
    explanation: { method: 'inclusive-thresholds', observations },
    uncertainty: { causalAttribution: 'unverified', confidence: null, reason: diagnosis.uncertainty },
    prediction: { status: 'unavailable', reason: 'no-qualified-predictor', horizon: null, value: null },
  };
}
