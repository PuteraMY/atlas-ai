export const defaultInferenceDeadlineMs = 2_000;
export const maxInferenceDeadlineMs = 15_000;
export const diagnosisRequestDeadlineMs = maxInferenceDeadlineMs + 2_000;

export function boundedInferenceDeadline(ms: number): number {
  return Number.isInteger(ms) && ms >= 250 && ms <= maxInferenceDeadlineMs ? ms : defaultInferenceDeadlineMs;
}
