import { describe, expect, it, vi } from 'vitest';
import { assess } from '../server/assessment';
import { faults, firstEligible } from './adapters';
import { correctFallback, evaluate, latencySummary } from './harness';
import { grade } from './rubric';

describe('offline evaluation rubric', () => {
  it('separates a legitimate secondary signal from a primary investigation', async () => {
    const secondary = await assess({ scenario: 'saturation' }, firstEligible);
    expect(grade('saturation', secondary)).toEqual({
      citationsValid: true, grounded: true, contractValid: true, relevant: false,
    });
    const primary = await assess({ scenario: 'saturation' }, async evidence => ({
      check: 'inspect-workload', evidenceId: evidence.find(e => e.metric === 'cpu')!.id,
    }));
    expect(grade('saturation', primary).relevant).toBe(true);
    primary.result.diagnosis.nextStep = 'Continue monitoring.';
    expect(grade('saturation', primary)).toMatchObject({ relevant: false, contractValid: false });
  });

  it('rejects numerically altered evidence, orphan references and citations to the wrong metric', async () => {
    const valid = await assess({ scenario: 'errors' }, firstEligible);
    const changed = structuredClone(valid);
    changed.result.evidence[0].value++;
    expect(grade('errors', changed)).toMatchObject({ citationsValid: false, grounded: false });
    const orphan = structuredClone(valid);
    orphan.result.diagnosis.evidenceIds = ['missing'];
    expect(grade('errors', orphan).citationsValid).toBe(false);
    valid.selection!.evidenceId = valid.result.evidence[0].id;
    expect(grade('errors', valid)).toMatchObject({ citationsValid: true, grounded: false });
  });

  it('requires the exact baseline restoration and correct reason on every fault', async () => {
    const baseline = await assess({ scenario: 'healthy' });
    const response = await assess({ scenario: 'healthy' }, firstEligible);
    expect(correctFallback(response, baseline, 'invalid-output')).toBe(true);
    expect(correctFallback(response, baseline, 'timeout')).toBe(false);
    response.result.diagnosis.uncertainty = 'Changed';
    expect(correctFallback(response, baseline, 'invalid-output')).toBe(false);
  });

  it('calculates nearest-rank percentiles in milliseconds', () => {
    const samples = Array.from({ length: 40 }, (_, i) => 40 - i);
    expect(latencySummary(samples)).toEqual({ samples: 40, p50Ms: 20, p95Ms: 38 });
    expect(() => latencySummary([])).toThrow();
  });

  it('exercises every named fault and both arms across all four scenarios', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    try {
      const pending = evaluate();
      await vi.runAllTimersAsync();
      const report = await pending;
      expect(report.offlineChecksPassed).toBe(true);
      expect(report.rows.map(row => row.scenario)).toEqual(['healthy', 'latency', 'errors', 'saturation']);
      expect(report.summary).toMatchObject({
        baselineRelevance: { passed: 4, total: 4 }, injectedRelevance: { passed: 3, total: 4 },
        acceptedSelectionRelevance: { passed: 2, total: 3 }, primaryHitsDelta: -1,
        fallback: { passed: 32, total: 32 }, invalidOutputRejection: { passed: 24, total: 24 },
      });
      for (const row of report.rows) {
        expect(row.faults.map(f => f.id)).toEqual(faults.map(f => f.id));
        expect(row.faults.find(f => f.id === 'deadline')).toMatchObject({ calls: 1, aborted: true, elapsedMs: 2000 });
        expect(row.baseline.latency.samples).toBe(40);
        expect(row.injected.latency.samples).toBe(40);
      }
    } finally {
      vi.useRealTimers();
    }
  });
});
