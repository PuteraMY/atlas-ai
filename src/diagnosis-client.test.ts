import { afterEach, describe, expect, it, vi } from 'vitest';
import { requestDiagnosis } from './diagnosis-client';
import { assessScenario } from './diagnosis-contract';
import { ruleDiagnosis } from './diagnostics';
import { generateTelemetry } from './engine';

const expected = assessScenario({ scenario: 'errors' });
afterEach(() => vi.unstubAllGlobals());

describe('dashboard diagnosis client', () => {
  it('sends only the scenario and returns the verified server result', async () => {
    const fetcher = vi.fn().mockResolvedValue(Response.json(expected));
    vi.stubGlobal('fetch', fetcher);
    const signal = new AbortController().signal;
    await expect(requestDiagnosis(expected, signal)).resolves.toEqual(expected);
    expect(fetcher).toHaveBeenCalledWith('/api/diagnose', expect.objectContaining({
      method: 'POST', body: '{"scenario":"errors"}', signal,
    }));
  });

  it.each([
    () => new Response('Bad gateway', { status: 502 }),
    () => new Response('<html>Static site</html>'),
    () => new Response('{', { headers: { 'Content-Type': 'application/json' } }),
    () => Response.json('x'.repeat(9000)),
    () => Response.json(assessScenario({ scenario: 'healthy' })),
    () => {
      const value = structuredClone(expected);
      value.result.evidence[0].value++;
      return Response.json(value);
    },
    () => {
      const value = structuredClone(expected);
      value.result.diagnosis.mode = 'model-assisted';
      return Response.json(value);
    },
    () => {
      const value = structuredClone(expected);
      value.result.diagnosis.evidenceIds.pop();
      return Response.json(value);
    },
  ])('rejects an unavailable service or invalid response (%#)', async makeResponse => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(makeResponse()));
    await expect(requestDiagnosis(expected, new AbortController().signal)).rejects.toThrow();
  });

  it('treats absent or non-finite evidence as unavailable', () => {
    const [sample] = generateTelemetry('errors');
    for (const samples of [[], [{ ...sample, cpu: Infinity }]]) {
      const result = ruleDiagnosis(samples);
      expect(result.fallbackReason).toBe('missing-data');
      expect(result.evidence).toEqual([]);
      expect(result.diagnosis.title).toBe('No telemetry available');
    }
  });
});
