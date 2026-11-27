import { describe, expect, it } from 'vitest';
import { corpus } from './phase4d5-corpus';
import { calibrate, conservativeFallback, decide, decideConservatively } from './phase4d5-benchmark';
import { chronoBaseline, type Samples } from './temporal-selector';

const active: Samples = [[215, 1, 45], [325, 1, 45], [355, 1, 45]];
const quiet: Samples = [[220, 1, 45], [215, 1, 45], [230, 1, 45]];
const pick = () => ({ lane: 0 as const, confidence: .98, margin: .5 });

describe('Phase 4D-6 conservative fallback', () => {
  const conflict: Samples = [[320, 1, 45], [340, 1, 45], [360, 7, 45]];
  const missing: Samples = [[320, 1, 45], [340, 1, 45], [360, null, 45]];
  it.each([conflict, missing].map(samples => ({ samples })))('blocks a confident chronology choice with incomplete or conflicting evidence', ({ samples }) => {
    expect(chronoBaseline(samples)).toBe(0);
    expect(decideConservatively(samples, pick, .95)).toEqual({
      source: 'deterministic', decision: expect.objectContaining({ lane: null, citations: [] }),
    });
  });
  it('abstains on recovery and implausible values', () => {
    expect(conservativeFallback([[410, 1, 45], [390, 1, 45], [370, 1, 45]]).lane).toBeNull();
    expect(conservativeFallback([[310, 1, 45], [320, -1, 45], [330, 1, 45]]).lane).toBeNull();
  });
  it.each([active, quiet, conflict, missing].map(samples => ({ samples })))('recovers the full baseline output on prediction faults', ({ samples }) => {
    const faults = [() => { throw new Error('injected'); }, () => ({ ...pick(), confidence: NaN }),
      () => ({ ...pick(), margin: .01 }), () => ({ ...pick(), lane: 1 as const })];
    for (const predict of faults) expect(decideConservatively(samples, predict, .95)).toEqual({
      source: 'deterministic', decision: conservativeFallback(samples),
    });
  });
  it('grounds a clear fallback in the two latest observed breaches', () => {
    expect(conservativeFallback([[305, 1, 45], [325, 1, 45], [355, 1, 45]])).toMatchObject({
      lane: 0, reason: 'persistent-breach', citations: [{ bin: 1, value: 325 }, { bin: 2, value: 355 }],
    });
  });
});

describe('Phase 4D-5 development benchmark', () => {
  it('generates repeatable, disjoint observations and reserves unseen families', () => {
    const splits = ['train', 'calibration', 'development', 'shift'] as const;
    const [train, , , shift] = splits.map(corpus);
    expect(corpus('train')).toEqual(train);
    const rows = splits.flatMap(corpus);
    expect(new Set(rows.map(e => JSON.stringify(e.samples))).size).toBe(rows.length);
    const known = new Set(train.map(e => e.family));
    expect(shift.every(e => !known.has(e.family))).toBe(true);
  });

  it('accepts a verified proposal with evidence and an explanation', () => {
    const result = decide(active, pick, .95);
    expect(result).toMatchObject({ lane: 0, final: 0, reason: 'accepted' });
    expect(result.evidence?.citations.map(c => c.bin)).toEqual([1, 2]);
    expect(result.explanation).toContain('latency');
  });

  it.each([active, quiet].map(samples => ({ samples })))('abstains and restores the exact chronology control on faults', ({ samples }) => {
    for (const [predict, reason] of [
      [() => { throw new Error('injected'); }, 'prediction-error'],
      [() => ({ ...pick(), confidence: NaN }), 'invalid'],
      [() => ({ ...pick(), margin: .01 }), 'low-confidence'],
      [() => ({ ...pick(), lane: 1 as const }), 'verification-rejected'],
    ] as const) {
      expect(decide(samples, predict, .95)).toMatchObject({ lane: null, final: chronoBaseline(samples), reason, evidence: null });
    }
  });

  it('selects abstain-all if no verified calibration proposal is safe', () => {
    expect(calibrate([
      { id: 'a', family: 'lead', samples: active, target: 0 },
      { id: 'b', family: 'conflict', samples: active, target: null },
    ], x => x[0] > 0 ? 4 : -4)).toMatchObject({ threshold: Infinity, accepted: 0, relevant: null });
  });
});
