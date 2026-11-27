import { describe, expect, it } from 'vitest';
import { assessEnrichedPolicy, type EnrichedReading, type EnrichedSample } from './enriched-policy';

const reading = (value: number, overrides: Partial<EnrichedReading> = {}): EnrichedReading => ({
  value, sampledAt: 90, availableAt: 95, source: 'observed', ...overrides,
});
const sample = (overrides: Partial<EnrichedSample> = {}): EnrichedSample => ({
  offered: reading(10), accepted: reading(10), completed: reading(10), failed: reading(0),
  timeouts: reading(0), depth: reading(0), saturation: reading(0.4), ...overrides,
});
const options = { asOf: 100, maxAge: 10 };

describe('offline enriched telemetry policy', () => {
  it('ranks multiple supported read-only checks and cites only their supporting readings', () => {
    const input = Object.freeze(sample({ offered: reading(20), failed: reading(2), saturation: reading(0.9) }));
    const result = assessEnrichedPolicy(input, options);
    expect(result.candidates.map(({ investigation, score }) => [investigation, score])).toEqual([
      ['inspect-admission', 2], ['inspect-failures', 1],
    ]);
    expect(result.decision).toEqual({ kind: 'investigate', candidate: result.candidates[0] });
    expect(result.candidates[0].evidence).toEqual([
      { metric: 'offered', ...input.offered }, { metric: 'accepted', ...input.accepted },
      { metric: 'saturation', ...input.saturation },
    ]);
  });

  it('retains tied backlog and timeout candidates without picking one by display order', () => {
    const result = assessEnrichedPolicy(sample({ completed: reading(7), depth: reading(3), timeouts: reading(1) }), options);
    expect(result.candidates.map(item => item.investigation)).toEqual(['inspect-backlog', 'inspect-timeouts']);
    expect(result.decision).toEqual({ kind: 'abstain', reason: 'ambiguous' });
  });

  it('abstains on a comparable admission contradiction even with independent support', () => {
    const result = assessEnrichedPolicy(sample({ offered: reading(8), failed: reading(1) }), options);
    expect(result.decision).toEqual({ kind: 'abstain', reason: 'contradiction' });
    expect(result.candidates).toEqual([]);
    expect(result.issues).toContainEqual({ reason: 'accepted-exceeds-offered', metrics: ['offered', 'accepted'] });
  });

  it('does not infer contradictions from different intervals or combine them for backlog evidence', () => {
    const result = assessEnrichedPolicy(sample({
      offered: reading(8, { sampledAt: 91 }), completed: reading(7, { sampledAt: 91 }), depth: reading(3), failed: reading(1),
    }), options);
    expect(result.issues).toEqual([
      { reason: 'incomparable', metrics: ['offered', 'accepted'] },
      { reason: 'incomparable', metrics: ['accepted', 'completed'] },
    ]);
    expect(result.candidates.map(item => item.investigation)).toEqual(['inspect-failures']);
  });

  it('excludes unavailable, stale, invalid, and missing readings from evidence', () => {
    const result = assessEnrichedPolicy(sample({
      failed: reading(3, { availableAt: 101 }), timeouts: reading(3, { sampledAt: 89 }),
      depth: reading(3, { availableAt: 89 }), saturation: reading(Infinity),
      offered: { value: null, sampledAt: null, availableAt: null, source: 'missing' },
    }), options);
    expect(result.issues.map(issue => issue.reason)).toEqual(['missing', 'unavailable', 'stale', 'invalid', 'invalid']);
    expect(result.evidence.map(item => item.metric)).toEqual(['accepted', 'completed']);
    expect(result.decision).toEqual({ kind: 'abstain', reason: 'insufficient-evidence' });
  });

  it('requires explicit opt-in for simulated evidence and ranks observed support first', () => {
    const simulated = (value: number) => reading(value, { source: 'simulated' });
    const input = sample({ offered: simulated(20), accepted: simulated(10), completed: simulated(10), saturation: simulated(1), failed: reading(1) });
    expect(assessEnrichedPolicy(input, options).candidates.map(item => item.investigation)).toEqual(['inspect-failures']);
    const result = assessEnrichedPolicy(input, { ...options, allowSimulated: true });
    expect(result.candidates.map(item => item.investigation)).toEqual(['inspect-failures', 'inspect-admission']);
    expect(result.candidates[1].evidence.every(item => item.source === 'simulated')).toBe(true);
  });

  it('monitors coherent quiet data including a draining queue, but abstains on unexplained pressure', () => {
    expect(assessEnrichedPolicy(sample({ completed: reading(12, { availableAt: 100 }) }), options).decision).toEqual({ kind: 'monitor' });
    expect(assessEnrichedPolicy(sample({ saturation: reading(0.95) }), options).decision).toEqual({ kind: 'abstain', reason: 'insufficient-evidence' });
    expect(assessEnrichedPolicy(sample(), { ...options, maxAge: -1 }).decision).toEqual({ kind: 'abstain', reason: 'invalid-options' });
  });
});
