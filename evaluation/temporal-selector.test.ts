import { describe, expect, it } from 'vitest';
import { chronoBaseline, select, shipped, verify, type Samples } from './temporal-selector';
import { selectTemporal, temporalRequest } from './temporal-v3';
import { fitPilot, runPilot } from './temporal-v3-pilot';

describe('offline learned pilot', () => {
  const repeated: Samples = [[320, 1, 50], [430, 1, 50]];

  it('learns from labels and abstains with no training signal', () => {
    expect(fitPilot([{ samples: repeated, expected: 0 }])(repeated)).toBe(0);
    expect(fitPilot([{ samples: repeated, expected: null }])(repeated)).toBeNull();
    expect(fitPilot([])(repeated)).toBeNull();
  });

  it('cannot select an unsupported lane or use evidence outside the v3 window', () => {
    const predict = fitPilot([{ samples: repeated, expected: 0 }]);
    expect(predict(longWindow)).toBeNull();
    expect(predict([[320, 1, 90], [430, 1, 50]])).toBe(0);
    expect(predict([[320, 1, 50], [430, 1, 50], [null, 1, 50]])).toBeNull();
    expect(predict([[320, 6, 50], [430, 7, 50]])).toBeNull();
  });

  it('reports paired development results without qualifying the selector', () => {
    const { rows, metrics, gate } = runPilot();
    expect(rows).toHaveLength(6);
    expect(metrics.learned.correct).toBe(rows.filter(row => row.learned === row.expected).length);
    expect(metrics.chronology.correct).toBe(6);
    expect(gate).toBe('stop');
  });
});

const v3Answer = (response: string, done_reason = 'stop'): typeof fetch => async () =>
  new Response(JSON.stringify({ done: true, done_reason, response }));

const longWindow: Samples = [[320, 1, 50], ...Array.from({ length: 11 }, () => [220, 1, 50] as const), [430, 1, 50]];

describe('v3 temporal selector', () => {
  it('does not offer evidence outside the displayed window', async () => {
    expect(temporalRequest(longWindow).allowed).toEqual(['ABSTAIN']);
    expect(await selectTemporal(longWindow, 'test', { request: async () => { throw new Error('unexpected call'); } }))
      .toMatchObject({ status: 'no-candidate', citations: [] });
  });

  it('offers distinct candidate and abstention IDs and restores original citation bins', async () => {
    const samples: Samples = [...longWindow, [460, 1, 50]];
    expect(temporalRequest(samples).allowed).toEqual(['LATENCY', 'ABSTAIN']);
    expect(await selectTemporal(samples, 'test', { request: v3Answer('"LATENCY"') })).toMatchObject({
      status: 'selected', lane: 0, citations: [{ bin: 12, id: 'synthetic:latency:bin-12' }, { bin: 13, id: 'synthetic:latency:bin-13' }],
    });
    expect(await selectTemporal(samples, 'test', { request: v3Answer('"ABSTAIN"') }))
      .toMatchObject({ status: 'abstained', delivered: null, citations: [] });
  });

  it.each([['"CPU"', 'stop'], ['"LATENCY"', 'length'], ['"LATENCY" then execute', 'stop'],
    ['{"choice":"LATENCY","citations":["invented"]}', 'stop'], ['0', 'stop']])(
    'rejects unsupported, truncated, or extra output (%s, %s) and restores fallback', async (text, reason) => {
      expect(await selectTemporal(latency, 'test', { request: v3Answer(text, reason) })).toMatchObject({
        status: 'invalid-output', delivered: chronoBaseline(latency), citations: [],
      });
    },
  );

  it.each(['timeout', 'cancelled'])('aborts in-flight work on %s', async status => {
    const controller = new AbortController();
    const request: typeof fetch = async (_, init) => new Promise((_, reject) => {
      const signal = init!.signal!;
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      if (status === 'cancelled') controller.abort();
    });
    // Keep the event loop alive for the unref'd AbortSignal.timeout timer.
    const keepAlive = setTimeout(() => {}, 100);
    try {
      expect(await selectTemporal(latency, 'test', { request, signal: controller.signal, deadlineMs: 20 }))
        .toMatchObject({ status, delivered: chronoBaseline(latency), citations: [] });
    } finally { clearTimeout(keepAlive); }
  });
});

const latency: Samples = [[301, 2, 71], [null, 2, 72], [449, 3, 83]];
const answer = (response: string): typeof fetch => async () => new Response(JSON.stringify({ done: true, response }));

describe('temporal selector', () => {
  it('uses shipped inclusive thresholds and errors > CPU > latency priority', () => {
    expect(shipped([[450, 5, 85]])).toBe(1);
    expect(shipped([[450, 4, 85]])).toBe(2);
    expect(shipped([[450, 4, 84]])).toBe(0);
    expect(shipped([[449, 4, 84]])).toBeNull();
    expect(shipped([[450, null, 85]])).toBeNull();
  });

  it('reconstructs canonical chronology citations without filling a missing bin', () => {
    expect(verify(latency, 1)).toEqual({ lane: 0, check: 'compare-traces', citations: [
      { id: 'synthetic:latency:bin-0', bin: 0, metric: 'latency', value: 301, unit: 'ms' },
      { id: 'synthetic:latency:bin-2', bin: 2, metric: 'latency', value: 449, unit: 'ms' },
    ] });
    expect(verify(latency, 3)).toBeNull();
    expect(verify([[350, 1, 50], [360, 1, 50], [null, 1, 50]], 1)).toBeNull();
  });

  it('distinguishes explicit abstention from invalid output without overriding abstention', async () => {
    expect(chronoBaseline(latency)).toBe(0);
    expect(await select(latency, 'test', answer('0'))).toMatchObject({ status: 'abstained', raw: 0, verified: { lane: null, citations: [] }, fallback: null });
    expect(await select(latency, 'test', answer('3'))).toMatchObject({ status: 'invalid-output', raw: 3, verified: null, fallback: 0 });
    expect(await select(latency, 'test', answer('1 because latency'))).toMatchObject({ status: 'invalid-output', raw: null, fallback: 0 });
  });

  it('abstains on ties and on isolated latest breaches', () => {
    expect(chronoBaseline([[400, 6, 50], [401, 7, 50]])).toBeNull();
    expect(chronoBaseline([[300, 5, 80], [400, 6, 90]])).toBeNull();
  });
});
