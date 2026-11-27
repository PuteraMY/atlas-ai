import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SelectCheck } from '../server/assessment';
import { assess } from '../server/hybrid-assessment';
import { assessScenario, isDiagnosisResponse } from './diagnosis-contract';
import { localProvider } from '../server/local-provider';
import { incidentThresholds } from './engine';

const request = { scenario: 'latency' } as const;
const baseline = assessScenario(request);
const latencyId = baseline.result.evidence.find(item => item.metric === 'latency')!.id;
const choice = { check: 'compare-traces', evidenceId: latencyId };

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('local provider transport (injected HTTP responses, not inference)', () => {
  it('requests bounded JSON and passes the selection through canonical validation', async () => {
    const transport = vi.fn<typeof fetch>(async () => Response.json({ done: true, response: '1' }));
    expect((await assess(request, localProvider('test-model', transport))).selection).toEqual(choice);
    const [url, init] = transport.mock.calls[0];
    expect(url).toBe('http://127.0.0.1:11434/api/generate');
    expect(init).toMatchObject({ redirect: 'error', signal: expect.any(AbortSignal) });
    const payload = JSON.parse(String(init?.body));
    expect(payload).toMatchObject({
      stream: false, model: 'test-model', raw: true, keep_alive: '10m',
      options: { temperature: 0, seed: 42, num_predict: 4, num_gpu: 0 },
      format: { type: 'integer', enum: [1, 0] },
    });
    expect(payload.prompt).toContain(`1=latency ${baseline.result.evidence.find(item => item.id === latencyId)!.value}/${incidentThresholds.latency}`);
  });

  it('offers multiple current threshold crossings and maps a non-top selection to its citation', async () => {
    const current = baseline.result.evidence.map(e => ({ ...e, value: incidentThresholds[e.metric] * (e.metric === 'errors' ? 3 : e.metric === 'latency' ? 2 : 0.5) }));
    const transport = vi.fn<typeof fetch>(async () => Response.json({ done: true, response: '2' }));
    const adapter = localProvider('test-model', transport)!;
    expect(await adapter(current, new AbortController().signal)).toEqual(choice);
    expect(JSON.parse(String(transport.mock.calls[0][1]?.body)).format.enum).toEqual([1, 2, 0]);
  });

  it.each([
    [() => Response.json({ done: true, response: '3' }), 'invalid-output'],
    [() => Response.json({ done: true, response: '0' }), 'invalid-output'],
    [() => new Response('x'.repeat(8193)), 'invalid-output'],
    [() => Response.json({ done: true, response: '{' }), 'invalid-output'],
    [() => Response.json({ done: true, response: '{}' }), 'invalid-output'],
    [() => Response.json({ done: true, response: JSON.stringify({ ...choice, check: 'inspect-workload' }) }), 'invalid-output'],
    [() => new Response('private', { status: 503 }), 'provider-error'],
  ] as const)('falls back without exposing provider contents (%#)', async (reply, reason) => {
    const response = await assess(request, localProvider('test-model', async () => reply()));
    expect(response.result).toEqual({ ...baseline.result, fallbackReason: reason });
  });

  it.each([[3500, 3500], [5000, 4900], [5001, 2000]])('propagates configured %i ms budget to the actual fetch signal', async (configured, effective) => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    vi.stubEnv('ATLAS_OLLAMA_DEADLINE_MS', String(configured));
    const transport = vi.fn<typeof fetch>((_, init) => new Promise((_, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new Error('cancelled')), { once: true });
    }));
    const pending = assess(request, localProvider('test-model', transport));
    const signal = transport.mock.calls[0][1]?.signal;
    await vi.advanceTimersByTimeAsync(effective - 1);
    expect(signal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(signal?.aborted).toBe(true);
    expect((await pending).result).toEqual({ ...baseline.result, fallbackReason: 'timeout' });
  });

  it('cancels an in-flight fetch when the caller disconnects', async () => {
    const caller = new AbortController();
    const transport = vi.fn<typeof fetch>(() => new Promise(() => {}));
    const pending = assess(request, localProvider('test-model', transport), caller.signal);
    caller.abort();
    expect(transport.mock.calls[0][1]?.signal?.aborted).toBe(true);
    expect((await pending).result).toEqual({ ...baseline.result, fallbackReason: 'timeout' });
  });

  it('allows only one in-flight request and aborts at the deadline', async () => {
    vi.useFakeTimers();
    const transport = vi.fn<typeof fetch>((_, init) => new Promise((_, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new Error('cancelled')), { once: true });
    }));
    const adapter = localProvider('test-model', transport);
    const first = assess(request, adapter);
    expect((await assess(request, adapter)).result.fallbackReason).toBe('provider-error');
    await vi.advanceTimersByTimeAsync(2000);
    expect((await first).result.fallbackReason).toBe('timeout');
    expect(transport).toHaveBeenCalledTimes(1);
  });
});
describe('server-side evidence selection (injected test adapter)', () => {
  it('accepts only a supported observational check and preserves M2 severity and approval', async () => {
    const adapter = vi.fn(async () => choice);
    const response = await assess(request, adapter);
    expect(adapter).toHaveBeenCalledTimes(1);
    expect(adapter).toHaveBeenCalledWith(baseline.result.evidence, expect.any(AbortSignal));
    expect(response.result.diagnosis).toMatchObject({
      mode: 'model-assisted', severity: 'warning', requiresApproval: true,
      nextStep: 'Compare request traces for slow dependencies in this window.',
    });
    expect(response.selection).toEqual(choice);
    expect(isDiagnosisResponse(response, baseline)).toBe(true);
    response.result.diagnosis.hypothesis = 'Unverified provider prose';
    expect(isDiagnosisResponse(response, baseline)).toBe(false);
  });

  it.each([
    null, 'malformed', { ...choice, extra: 'arbitrary instructions' },
    { ...choice, check: 'modify-service' }, { ...choice, evidenceId: 'missing' },
    { ...choice, check: 'inspect-errors' },
    { check: 'inspect-errors', evidenceId: baseline.result.evidence.find(item => item.metric === 'errors')!.id },
  ])('falls back on unsafe, unsupported or ungrounded selections (%#)', async candidate => {
    const response = await assess(request, async () => candidate);
    expect(response.result.fallbackReason).toBe('invalid-output');
    expect(response.result.diagnosis).toEqual(baseline.result.diagnosis);
    expect(isDiagnosisResponse(response, baseline)).toBe(true);
  });

  it('uses rules when disabled and suppresses provider error details', async () => {
    expect(await assess(request)).toEqual(baseline);
    const response = await assess(request, async () => { throw new Error('private provider detail'); });
    expect(response.result.fallbackReason).toBe('provider-error');
    expect(JSON.stringify(response)).not.toContain('private');
  });

  it('enforces a deadline, signals cancellation and never retries a stalled adapter', async () => {
    vi.useFakeTimers();
    const adapter = vi.fn<SelectCheck>(() => new Promise<never>(() => {}));
    const pending = assess(request, adapter);
    await vi.advanceTimersByTimeAsync(2000);
    expect((await pending).result.fallbackReason).toBe('timeout');
    expect(adapter).toHaveBeenCalledTimes(1);
    expect(adapter.mock.calls[0][1].aborted).toBe(true);
  });
});
