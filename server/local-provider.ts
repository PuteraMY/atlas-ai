import type { SelectCheck } from './assessment';
import { incidentThresholds } from '../src/engine';

// An explicitly enabled, local Ollama daemon is the only network destination.
export function localProvider(model: string | undefined, request = fetch): SelectCheck | undefined {
  if (!model?.trim()) return;
  let busy = false;
  return async (evidence, signal) => {
    const checks = { errors: 'inspect-errors', latency: 'compare-traces', cpu: 'inspect-workload' } as const;
    const candidates = evidence.filter(e => Number.isFinite(e.value) && e.value >= incidentThresholds[e.metric])
      .sort((a, b) => b.value / incidentThresholds[b.metric] - a.value / incidentThresholds[a.metric]);
    if (!candidates.length) return null;
    if (busy) throw new Error('Local inference already running');
    busy = true;
    try {
      const response = await request('http://127.0.0.1:11434/api/generate', {
        method: 'POST', redirect: 'error', signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model, stream: false, raw: true, keep_alive: '10m',
          options: { temperature: 0, seed: 42, num_predict: 4, num_ctx: 512, num_gpu: 0 },
          format: { type: 'integer', enum: candidates.map((_, index) => index + 1).concat(0) },
          prompt: `Read-only triage. 0=abstain. Pick the strongest signal by index.\n${candidates.map((item, index) =>
            `${index + 1}=${item.metric} ${item.value}/${incidentThresholds[item.metric]}`).join('\n')}\nIndex:`,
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
        if (envelope?.done !== true || typeof envelope.response !== 'string' || !/^[0-3]$/.test(envelope.response.trim())) return null;
        const selected = candidates[Number(envelope.response.trim()) - 1];
        return selected ? { check: checks[selected.metric], evidenceId: selected.id } : null;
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
