import { chronology, chronoBaseline, endpoint, type Samples } from './temporal-selector';

const ids = ['LATENCY', 'ERRORS', 'CPU'] as const;
const abstain = 'ABSTAIN';
const cuts = [300, 5, 80];

export function temporalRequest(samples: Samples) {
  const window = samples.slice(-12);
  const candidates = chronology(window).filter(c => c.citations.length > 0);
  const rows = candidates.map(c => {
    const pattern = window.map(row => {
      const value = row[c.lane];
      return value === null || !Number.isFinite(value) ? '?' : value > cuts[c.lane] ? '+' : '.';
    }).join('');
    return `${ids[c.lane]} ${pattern} trailing=${c.streak} trend=${c.direction > 0 ? 'up' : c.direction < 0 ? 'down' : 'flat/unknown'}`;
  });
  const allowed = [...candidates.map(c => ids[c.lane]), abstain];
  const prompt = `Choose a read-only investigation from the rows. Oldest to newest: + breach, . normal, ? missing. Prefer a persistent active breach that leads other signals. Ignore cleared signals. Use ABSTAIN when the evidence does not distinguish the choices. Return the row name or ABSTAIN.\n${rows.join('\n')}`;
  return { candidates, allowed, prompt };
}

export async function selectTemporal(samples: Samples, model: string, options: {
  request?: typeof fetch; signal?: AbortSignal; deadlineMs?: number; constrained?: boolean;
} = {}) {
  const started = performance.now();
  const { candidates, allowed, prompt } = temporalRequest(samples);
  const fallback = chronoBaseline(samples);
  const deadlineMs = options.deadlineMs ?? 4900;
  const timeout = AbortSignal.timeout(deadlineMs);
  const signal = options.signal ? AbortSignal.any([timeout, options.signal]) : timeout;
  const request = options.request ?? fetch;
  let envelope: unknown = null;
  let text: string | null = null;
  let raw: string | null = null;
  const finish = (status: string, candidate?: typeof candidates[number]) => ({
    status, envelope, text, raw, lane: candidate?.lane ?? null,
    citations: candidate?.citations.map(c => ({ ...c, bin: c.bin + Math.max(0, samples.length - 12),
      id: `synthetic:${c.metric}:bin-${c.bin + Math.max(0, samples.length - 12)}` })) ?? [],
    delivered: candidate?.lane ?? (status === 'abstained' || status === 'no-candidate' ? null : fallback),
    ms: performance.now() - started,
  });
  const stopped = () => options.signal?.aborted ? 'cancelled' : 'timeout';
  if (signal.aborted) return finish(stopped());
  if (candidates.length === 0) return finish('no-candidate');
  try {
    const constrained = options.constrained !== false;
    const response = await request(`${endpoint}/api/generate`, {
      method: 'POST', redirect: 'error', signal, headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, stream: false, keep_alive: '10m', prompt,
        options: { temperature: 0, seed: 42, num_predict: 16, num_ctx: 512, num_gpu: 0, num_thread: 2 },
        ...(constrained ? { format: { type: 'string', enum: allowed } } : {}),
      }),
    });
    if (!response.ok || !response.body) {
      await response.body?.cancel();
      return finish('provider-error');
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let body = '', bytes = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > 8192) { await reader.cancel(); return finish('invalid-output'); }
        body += decoder.decode(value, { stream: true });
      }
    } finally { reader.releaseLock(); }
    if (signal.aborted || performance.now() - started >= deadlineMs) return finish(stopped());
    try { envelope = JSON.parse(body + decoder.decode()); } catch { return finish('invalid-output'); }
    const result = envelope as { done?: unknown; done_reason?: unknown; response?: unknown } | null;
    text = typeof result?.response === 'string' ? result.response : null;
    if (result?.done !== true || result.done_reason !== 'stop' || text === null) return finish('invalid-output');
    try {
      const parsed: unknown = constrained ? JSON.parse(text) : text.trim();
      raw = typeof parsed === 'string' ? parsed : null;
    } catch { return finish('invalid-output'); }
    if (raw === abstain) return finish('abstained');
    const candidate = candidates.find(c => ids[c.lane] === raw);
    return candidate ? finish('selected', candidate) : finish('invalid-output');
  } catch {
    return finish(signal.aborted || performance.now() - started >= deadlineMs ? stopped() : 'provider-error');
  }
}
