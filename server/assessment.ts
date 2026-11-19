import { applySelection, assessScenario, fallbackResponse, type DiagnosisRequest } from '../src/diagnosis-contract';
import type { Evidence } from '../src/diagnostics';

// Only an explicitly supplied server adapter can run. There is no network provider in M3A.
export type SelectCheck = (evidence: readonly Evidence[], signal: AbortSignal) => Promise<unknown>;

export async function assess(request: DiagnosisRequest, selectCheck?: SelectCheck) {
  const baseline = assessScenario(request);
  if (!selectCheck || !baseline.result.evidence.length) return baseline;

  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new Error('Assessment deadline'));
      }, 2000);
    });
    const selection = await Promise.race([selectCheck(structuredClone(baseline.result.evidence), controller.signal), timeout]);
    return applySelection(baseline, selection) ?? fallbackResponse(baseline, 'invalid-output');
  } catch {
    return fallbackResponse(baseline, controller.signal.aborted ? 'timeout' : 'provider-error');
  } finally {
    clearTimeout(timer);
  }
}
