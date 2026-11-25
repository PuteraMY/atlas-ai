import { selectInvestigation, type DiagnosisRequest } from '../src/diagnosis-contract';
import { boundedInferenceDeadline, defaultInferenceDeadlineMs } from '../src/diagnosis-deadlines';
import { generateTelemetry } from '../src/engine';
import { assess, type SelectCheck } from './assessment';

// Keep the frozen offline assessment path unchanged. Only the runtime adapter has a configurable budget.
export async function assessRuntime(request: DiagnosisRequest, selectCheck?: SelectCheck, deadlineMs = defaultInferenceDeadlineMs) {
  const response = await assess(request);
  const baseline = response.result;
  if (!selectCheck || !baseline.evidence.length) return response;
  const controller = new AbortController();
  const fallback = (fallbackReason: 'timeout' | 'provider-error' | 'invalid-output') =>
    ({ ...response, result: { ...baseline, fallbackReason } });
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new Error('Inference deadline'));
      }, boundedInferenceDeadline(deadlineMs));
    });
    const selected = await Promise.race([selectCheck(structuredClone(baseline.evidence), controller.signal), timeout]);
    if (controller.signal.aborted) return fallback('timeout');
    const assessment = selectInvestigation(generateTelemetry(request.scenario), baseline, selected);
    return assessment ? { scenario: request.scenario, ...assessment } : fallback('invalid-output');
  } catch {
    return fallback(controller.signal.aborted ? 'timeout' : 'provider-error');
  } finally {
    clearTimeout(timer);
  }
}
