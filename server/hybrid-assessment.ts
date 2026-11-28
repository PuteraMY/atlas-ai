import { selectInvestigation, type Assessment, type DiagnosisRequest } from '../src/diagnosis-contract';
import { ruleDiagnosis } from '../src/diagnostics';
import { generateTelemetry } from '../src/engine';
import type { SelectCheck } from './assessment';

export function inferenceBudgetMs(value = process.env.ATLAS_OLLAMA_DEADLINE_MS): number {
  if (!value || !/^\d+$/.test(value)) return 2000;
  const ms = Number(value);
  return Number.isSafeInteger(ms) && ms >= 1 && ms <= 5000 ? ms : 2000;
}

// Preserve the pinned historical assessment for the M3 research comparators.
export async function assess(request: DiagnosisRequest, selectCheck?: SelectCheck, signal?: AbortSignal, startedAt = performance.now()) {
  const samples = generateTelemetry(request.scenario);
  const baseline = ruleDiagnosis(samples);
  const scenario = request.scenario;
  if (!selectCheck || !baseline.evidence.length) return { scenario, result: baseline };
  const fallback = (fallbackReason: 'invalid-output' | 'timeout' | 'provider-error'): Assessment & { scenario: typeof scenario } =>
    ({ scenario, result: { ...baseline, fallbackReason } });

  // Reserve 100 ms for verification, fallback and serialization at the 5 s ceiling.
  const expiresAt = startedAt + Math.min(inferenceBudgetMs(), 4900);
  const remaining = expiresAt - performance.now();
  if (signal?.aborted || remaining <= 0) return fallback('timeout');
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener('abort', abort, { once: true });
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<never>((_, reject) => {
      controller.signal.addEventListener('abort', () => reject(new Error('Assessment cancelled')), { once: true });
      timer = setTimeout(abort, Math.ceil(remaining));
    });
    const selection = await Promise.race([selectCheck(structuredClone(baseline.evidence), controller.signal), timeout]);
    if (controller.signal.aborted || performance.now() >= expiresAt) return fallback('timeout');
    const verified = selectInvestigation(samples, baseline, selection);
    if (controller.signal.aborted || performance.now() >= expiresAt) return fallback('timeout');
    return verified ? { scenario, ...verified } : fallback('invalid-output');
  } catch {
    return fallback(controller.signal.aborted || performance.now() >= expiresAt ? 'timeout' : 'provider-error');
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}
