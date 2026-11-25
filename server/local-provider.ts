import type { SelectCheck } from './assessment';
import { boundedInferenceDeadline, defaultInferenceDeadlineMs, maxInferenceDeadlineMs } from '../src/diagnosis-deadlines';
import { incidentThresholds } from '../src/engine';

// An explicitly enabled, local Ollama daemon is the only network destination.
export function localProvider(model: string | undefined, request = fetch, warm = false): SelectCheck | undefined {
  if (!model?.trim()) return;
  const readiness = warm ? warmLocalModel(model, request) : undefined;
  let busy = false;
  return async (evidence, signal) => {
    if (busy) throw new Error('Local inference already running');
    busy = true;
    try {
      if (readiness) await readiness;
      signal.throwIfAborted();
      const response = await request('http://127.0.0.1:11434/api/generate', {
        method: 'POST', redirect: 'error', signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model, stream: false, keep_alive: '5m', options: { temperature: 0, seed: 42, num_predict: 48 },
          format: {
            type: 'object', additionalProperties: false, required: ['check', 'evidenceId'],
            properties: {
              check: { enum: ['inspect-errors', 'compare-traces', 'inspect-workload'] },
              evidenceId: { enum: evidence.map(e => e.id) },
            },
          },
          prompt: 'Pick one breached metric (value >= limit). Priority: errors, latency, cpu. ' +
            'Map errors to inspect-errors, latency to compare-traces, cpu to inspect-workload. ' +
            'Return JSON with check and the matching evidenceId.\n' +
            evidence.map(e => `${e.metric} ${e.value} limit ${incidentThresholds[e.metric]} id ${e.id}`).join('\n'),
        }),
      });
      if (!response.ok || !response.body) {
        await response.body?.cancel();
        throw new Error('Local inference unavailable');
      }
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let bytes = 0;
      let body = '';
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          bytes += value.byteLength;
          if (bytes > 8192) {
            await reader.cancel();
            return null;
          }
          body += decoder.decode(value, { stream: true });
        }
      } finally {
        reader.releaseLock();
      }
      try {
        const envelope = JSON.parse(body + decoder.decode());
        return envelope?.done === true && typeof envelope.response === 'string' ? JSON.parse(envelope.response) : null;
      } catch {
        return null;
      }
    } finally {
      busy = false;
    }
  };
}

export async function warmLocalModel(model: string, request = fetch): Promise<boolean> {
  try {
    const response = await request('http://127.0.0.1:11434/api/generate', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(maxInferenceDeadlineMs),
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, stream: false, keep_alive: '5m' }),
    });
    await response.body?.cancel();
    return response.ok;
  } catch {
    return false;
  }
}

export function configuredInferenceDeadline() {
  return boundedInferenceDeadline(Number(process.env.ATLAS_OLLAMA_DEADLINE_MS ?? defaultInferenceDeadlineMs));
}

// Ollama also supports hosted models; a loopback URL alone does not guarantee local execution.
export function configuredLocalProvider(warm = true) {
  return process.env.ATLAS_OLLAMA_LOCAL_ONLY === '1' ? localProvider(process.env.ATLAS_OLLAMA_MODEL, fetch, warm) : undefined;
}
