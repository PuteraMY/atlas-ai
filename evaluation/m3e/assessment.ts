import { ruleDiagnosis, type DiagnosticResult } from '../../src/diagnostics';
import type { Signal } from '../../src/engine';
import { auditDecision } from './audit';
import { buildHistory, historyDecision, type Decision, type History } from './history';

export type HistoryAdapter = (history: History, signal: AbortSignal) => Promise<unknown>;
export type HistoryResult =
  | { mode: 'history'; requiresApproval: true; decision: Decision }
  | { mode: 'fallback'; reason: 'timeout' | 'provider-error' | 'invalid-output'; baseline: DiagnosticResult };

const scripted: HistoryAdapter = async history => historyDecision(history);

// Evaluation-only dispatch. Explicit abstention is a successful, delivered decision.
// Fault metadata belongs to the envelope so the M2 response is preserved byte for byte.
export async function assessHistory(samples: Signal[], adapter: HistoryAdapter = scripted): Promise<HistoryResult> {
  return assessWindow(samples, adapter, (window, value) => auditDecision(window, value).grounded);
}

// Shared offline dispatch. Every arm gets its own projected samples and validation contract.
export async function assessWindow(samples: Signal[], adapter: HistoryAdapter,
  validate: (window: Signal[], value: unknown) => boolean): Promise<HistoryResult> {
  const window = samples.slice(-4).map(sample => ({ ...sample }));
  const history = buildHistory(window);
  const controller = new AbortController();
  const expiresAt = performance.now() + 2000;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const fallback = (reason: 'timeout' | 'provider-error' | 'invalid-output'): HistoryResult =>
    ({ mode: 'fallback', reason, baseline: ruleDiagnosis(window) });
  function expired() {
    if (performance.now() >= expiresAt) controller.abort();
    return controller.signal.aborted;
  }
  try {
    const deadline = new Promise<never>((_, reject) => {
      function onDeadline() {
        const remaining = expiresAt - performance.now();
        if (remaining > 0) {
          // A timer wake-up can precede its monotonic deadline on the runner.
          timer = setTimeout(onDeadline, Math.ceil(remaining));
          return;
        }
        controller.abort();
        reject(new Error('History assessment deadline'));
      }
      timer = setTimeout(onDeadline, 2000);
    });
    const raw = await Promise.race([adapter(history, controller.signal), deadline]);
    if (expired()) return fallback('timeout');
    // Detach the delivered value from the adapter before validating it.
    let decision: unknown;
    try {
      decision = structuredClone(raw);
    } catch {
      return fallback(expired() ? 'timeout' : 'invalid-output');
    }
    const valid = validate(window, decision);
    if (expired()) return fallback('timeout');
    if (!valid) return fallback('invalid-output');
    return { mode: 'history', requiresApproval: true, decision: decision as Decision };
  } catch {
    return fallback(expired() ? 'timeout' : 'provider-error');
  } finally {
    clearTimeout(timer);
  }
}
