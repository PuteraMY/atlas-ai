import { describe, expect, it } from 'vitest';
import { chronoBaseline, select, shipped, verify, type Samples } from './temporal-selector';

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
