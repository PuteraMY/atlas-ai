import { describe, expect, it } from 'vitest';
import { analyze, generateTelemetry, incidentThresholds, scenarios } from './engine';
import { assessScenario, applySelection } from './diagnosis-contract';
import { displayFinding, storyMetric, timeline } from './replay';

describe('scenario narrative', () => {
  it('locates the healthy start, first threshold crossing and latest error observation', () => {
    const events = timeline(generateTelemetry('errors'), 'errors');
    expect(events.map(e => [e.kind, e.sample.time, e.sample.errors, e.severity])).toEqual([
      ['initial', '09:00', 0.2, 'healthy'], ['crossing', '09:40', 6.1, 'critical'], ['latest', '09:55', 11.8, 'critical'],
    ]);
  });
  it('honors inclusive thresholds and preserves the underlying severity precedence', () => {
    const samples = generateTelemetry('healthy').slice(0, 3);
    samples[1] = { ...samples[1], latency: incidentThresholds.latency, errors: incidentThresholds.errors };
    const crossing = timeline(samples, 'latency').find(e => e.kind === 'crossing');
    expect(crossing?.index).toBe(1);
    expect(crossing?.severity).toBe(analyze([samples[1]]).severity);
    expect(timeline([], 'errors')).toEqual([]);
  });
  it.each(scenarios)('uses fixture timestamps and localizes the canonical finding for %s', scenario => {
    const samples = generateTelemetry(scenario);
    const events = timeline(samples, storyMetric(scenario));
    expect(events.at(-1)?.sample).toEqual(samples.at(-1));
    expect(events.some(e => e.kind === 'crossing')).toBe(scenario !== 'healthy');
    const base = assessScenario({ scenario });
    const ms = displayFinding(base, true);
    for (const key of ['title', 'hypothesis', 'nextStep', 'uncertainty'] as const) {
      expect(displayFinding(base, false)[key]).toBe(base.result.diagnosis[key]);
      expect(ms[key]).not.toBe(base.result.diagnosis[key]);
    }
  });
  it('retains an evidence-validated selection when translating the investigation', () => {
    const base = assessScenario({ scenario: 'errors' });
    const selected = applySelection(base, { check: 'inspect-errors', evidenceId: base.result.evidence[1].id })!;
    expect(displayFinding(selected, true).nextStep).toContain('kod status');
    expect(displayFinding(selected, false).nextStep).toBe(selected.result.diagnosis.nextStep);
  });
});
