import { afterEach, describe, expect, it, vi } from 'vitest';
import { assess, type SelectCheck } from '../server/assessment';
import { assessScenario, isDiagnosisResponse } from './diagnosis-contract';

const request = { scenario: 'latency' } as const;
const baseline = assessScenario(request);
const latencyId = baseline.result.evidence.find(item => item.metric === 'latency')!.id;
const choice = { check: 'compare-traces', evidenceId: latencyId };

afterEach(() => vi.useRealTimers());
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
