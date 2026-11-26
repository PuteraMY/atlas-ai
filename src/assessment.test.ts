import { afterEach, describe, expect, it, vi } from 'vitest';
import { assess, type SelectCheck } from '../server/assessment';
import { assessScenario, isDiagnosisResponse } from './diagnosis-contract';
import { localProvider } from '../server/local-provider';
import { incidentThresholds } from './engine';

const request = { scenario: 'latency' } as const;
const baseline = assessScenario(request);
const latencyId = baseline.result.evidence.find(item => item.metric === 'latency')!.id;
const choice = { check: 'compare-traces', evidenceId: latencyId };

afterEach(() => vi.useRealTimers());

describe('local provider transport (injected HTTP responses, not inference)', () => {
  it('requests bounded JSON and passes the selection through canonical validation', async () => {
    const transport = vi.fn<typeof fetch>(async () => Response.json({ done: true, response: JSON.stringify(choice) }));
    expect((await assess(request, localProvider('test-model', transport))).selection).toEqual(choice);
    const [url, init] = transport.mock.calls[0];
    expect(url).toBe('http://127.0.0.1:11434/api/generate');
    expect(init).toMatchObject({ redirect: 'error', signal: expect.any(AbortSignal) });
    const payload = JSON.parse(String(init?.body));
    expect(payload).toMatchObject({
      stream: false, model: 'test-model', options: { temperature: 0, seed: 42, num_predict: 48 },
      format: { anyOf: [
        { additionalProperties: false, required: ['check', 'evidenceId'], properties: {
          check: { enum: ['inspect-errors', 'compare-traces', 'inspect-workload'] },
          evidenceId: { enum: baseline.result.evidence.map(e => e.id) },
        } },
        { additionalProperties: false, properties: {} },
      ] },
    });
    expect(JSON.parse(payload.prompt.split('\n')[1])).toContainEqual([latencyId, 'latency',
      baseline.result.evidence.find(item => item.id === latencyId)!.value, incidentThresholds.latency]);
  });

  it.each([
    [() => new Response('x'.repeat(8193)), 'invalid-output'],
    [() => Response.json({ done: true, response: '{' }), 'invalid-output'],
    [() => Response.json({ done: true, response: '{}' }), 'invalid-output'],
    [() => Response.json({ done: true, response: JSON.stringify({ ...choice, check: 'inspect-workload' }) }), 'invalid-output'],
    [() => new Response('private', { status: 503 }), 'provider-error'],
  ] as const)('falls back without exposing provider contents (%#)', async (reply, reason) => {
    const response = await assess(request, localProvider('test-model', async () => reply()));
    expect(response.result).toEqual({ ...baseline.result, fallbackReason: reason });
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
