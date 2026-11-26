import { analyze } from '../src/engine';
import { inferenceBudgetMs } from '../server/hybrid-assessment';

export type Samples = readonly (readonly [number | null, number | null, number | null])[];
export const lanes = [0, 1, 2] as const;
export type Lane = typeof lanes[number];
const metrics = ['latency', 'errors', 'cpu'] as const;
const cuts = [300, 5, 80] as const;
const checks = ['compare-traces', 'inspect-errors', 'inspect-workload'] as const;
export const endpoint = 'http://127.0.0.1:11434';
const finite = (n: number | null | undefined): n is number => typeof n === 'number' && Number.isFinite(n);

export function shipped(samples: Samples): Lane | null {
  const last = samples.at(-1);
  if (!last || !last.every(finite)) return null; // shipped missing-data behavior
  const title = analyze([{ time: '', latency: last[0]!, errors: last[1]!, cpu: last[2]!, requests: 0 }]).title;
  return title === 'Elevated request failures' ? 1 : title === 'Compute saturation detected' ? 2 :
    title === 'Response latency degradation' ? 0 : null;
}

export function chronology(samples: Samples) {
  return lanes.map(lane => {
    const observed = samples.flatMap((row, bin) => {
      const value = row[lane];
      return finite(value) ? [{ id: `synthetic:${metrics[lane]}:bin-${bin}`, bin, metric: metrics[lane], value, unit: lane === 0 ? 'ms' : '%' }] : [];
    });
    const breaches = observed.filter(e => e.value > cuts[lane]);
    const latest = breaches.at(-1);
    const previous = breaches.at(-2);
    const citations = latest && previous && latest.bin === samples.length - 1 ? [previous, latest] : [];
    let streak = 0;
    for (let i = samples.length - 1; i >= 0; i--) {
      const v = samples[i][lane];
      if (!finite(v) || v <= cuts[lane]) break;
      streak++;
    }
    // Gaps break persistence; compare only neighboring known observations for direction.
    const prior = samples.at(-2)?.[lane];
    const now = samples.at(-1)?.[lane];
    const direction = finite(prior) && finite(now) ? Math.sign(now - prior) : 0;
    return { lane, citations, streak, direction, breaches: breaches.length };
  });
}

export function chronoBaseline(samples: Samples): Lane | null {
  const ranked = chronology(samples).filter(c => c.citations.length)
    .map(c => ({ lane: c.lane, score: 2 * c.streak + c.breaches + c.direction }))
    .sort((a, b) => b.score - a.score);
  return ranked[0] && ranked[0].score > (ranked[1]?.score ?? 0) + 1 ? ranked[0].lane : null;
}

export function verify(samples: Samples, choice: number | null) {
  if (choice === 0) return { lane: null, check: null, citations: [] };
  const candidate = chronology(samples).find(c => c.lane + 1 === choice && c.citations.length);
  return candidate ? { lane: candidate.lane, check: checks[candidate.lane], citations: candidate.citations } : null;
}

export async function select(samples: Samples, model: string, request = fetch) {
  const started = performance.now();
  const budget = Math.min(inferenceBudgetMs(), 4900);
  const signal = AbortSignal.timeout(budget);
  let text: string | null = null;
  let envelope: unknown = null;
  let raw: number | null = null;
  const finish = (status: 'selected' | 'abstained' | 'invalid-output' | 'timeout' | 'provider-error', verified: ReturnType<typeof verify> = null) => ({
    status, text, envelope, raw, verified, fallback: verified ? verified.lane : chronoBaseline(samples), ms: performance.now() - started,
  });
  try {
    const prompt = `Pick one read-only service check. Rows are 5-minute samples oldest first; ? is missing. Columns: latency ms, errors %, CPU %.\n${samples.slice(-12).map(row => row.map(v => finite(v) ? v : '?').join(' ')).join('\n')}\n1 latency >300, 2 errors >5, 3 CPU >80. Favor a current breach with repeated evidence, lead or worsening. If tied, isolated or unclear, choose 0. Reply with one digit.\nChoice: `;
    const response = await request(`${endpoint}/api/generate`, {
      method: 'POST', redirect: 'error', signal, headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, stream: false, raw: true, keep_alive: '10m', prompt,
        options: { temperature: 0, seed: 42, num_predict: 4, num_ctx: 512, num_gpu: 0 },
        format: { type: 'integer', enum: [0, 1, 2, 3] } }),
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
    if (signal.aborted || performance.now() - started >= budget) return finish('timeout');
    try { envelope = JSON.parse(body + decoder.decode()); } catch { return finish('invalid-output'); }
    const output = envelope as { done?: unknown; response?: unknown } | null;
    text = typeof output?.response === 'string' ? output.response : null;
    if (output?.done !== true || text === null || !/^[0-3]$/.test(text.trim())) return finish('invalid-output');
    raw = Number(text.trim());
    const verified = verify(samples, raw);
    return verified ? finish(raw === 0 ? 'abstained' : 'selected', verified) : finish('invalid-output');
  } catch {
    return finish(signal.aborted || performance.now() - started >= budget ? 'timeout' : 'provider-error');
  }
}
