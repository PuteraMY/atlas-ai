import type { SelectCheck } from './assessment';
import { incidentThresholds } from '../src/engine';

// An explicitly enabled, local Ollama daemon is the only network destination.
export function localProvider(model: string | undefined, request = fetch): SelectCheck | undefined {
  if (!model?.trim()) return;
  let busy = false;
  return async (evidence, signal) => {
    if (busy) throw new Error('Local inference already running');
    busy = true;
    try {
      const response = await request('http://127.0.0.1:11434/api/generate', {
        method: 'POST', redirect: 'error', signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model, stream: false, options: { temperature: 0, seed: 42, num_predict: 48 },
          format: {
            anyOf: [
              {
                type: 'object', additionalProperties: false, required: ['check', 'evidenceId'],
                properties: {
                  check: { enum: ['inspect-errors', 'compare-traces', 'inspect-workload'] },
                  evidenceId: { enum: evidence.map(e => e.id) },
                },
              },
              { type: 'object', additionalProperties: false, properties: {} },
            ],
          },
          prompt: 'Pick a read-only check for value >= threshold. Priority: errors (inspect-errors), latency (compare-traces), cpu (inspect-workload). ' +
            'Return {"check":...,"evidenceId":...} using the exact ID, or {} if none. Rows: [id,metric,value,threshold]\n' +
            JSON.stringify(evidence.map(e => [e.id, e.metric, e.value, incidentThresholds[e.metric]])),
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

// Ollama also supports hosted models; a loopback URL alone does not guarantee local execution.
export function configuredLocalProvider() {
  return process.env.ATLAS_OLLAMA_LOCAL_ONLY === '1' ? localProvider(process.env.ATLAS_OLLAMA_MODEL) : undefined;
}
