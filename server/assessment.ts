import { selectInvestigation, type Assessment, type DiagnosisRequest } from '../src/diagnosis-contract';
import { ruleDiagnosis, type Evidence } from '../src/diagnostics';
import { generateTelemetry, type Signal } from '../src/engine';

// Only an explicitly supplied server adapter can run. There is no network provider in M3A.
export type SelectCheck = (evidence: readonly Evidence[], signal: AbortSignal) => Promise<unknown>;

export async function assess(request: DiagnosisRequest, selectCheck?: SelectCheck) {
  return { scenario: request.scenario, ...await assessSamples(generateTelemetry(request.scenario), selectCheck) };
}

// The HTTP entry point accepts only a scenario ID. The offline runner supplies its own fixtures here.
export async function assessSamples(samples: Signal[], selectCheck?: SelectCheck): Promise<Assessment> {
  const baseline = ruleDiagnosis(samples);
  if (!selectCheck || !baseline.evidence.length) return { result: baseline };
  const fallback = (fallbackReason: 'invalid-output' | 'timeout' | 'provider-error'): Assessment =>
    ({ result: { ...baseline, fallbackReason } });

  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new Error('Assessment deadline'));
      }, 2000);
    });
    const selection = await Promise.race([selectCheck(structuredClone(baseline.evidence), controller.signal), timeout]);
    // An adapter can settle from its abort listener before the timer rejection wins the race.
    if (controller.signal.aborted) return fallback('timeout');
    return selectInvestigation(samples, baseline, selection) ?? fallback('invalid-output');
  } catch {
    return fallback(controller.signal.aborted ? 'timeout' : 'provider-error');
  } finally {
    clearTimeout(timer);
  }
}
