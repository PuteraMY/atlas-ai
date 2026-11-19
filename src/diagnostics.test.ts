import { describe, expect, it } from 'vitest';
import { analyze, generateTelemetry, type Signal } from './engine';
import { snapshot, validateDiagnosis } from './diagnostics';

const samples = generateTelemetry('latency');
const valid = () => ({
  mode: 'model-assisted', severity: analyze(samples).severity,
  title: 'Observed latency', hypothesis: 'A dependency might be slow.',
  nextStep: 'Inspect traces manually.', evidenceIds: [snapshot(samples)[0].id],
  uncertainty: 'Not a confirmed root cause.', requiresApproval: true,
});

describe('M2 evidence-bound diagnosis', () => {
  it('labels synthetic telemetry and keeps stable IDs', () => {
    expect(snapshot(samples)).toHaveLength(3);
    expect(snapshot(samples).every((x) => x.source === 'synthetic-telemetry')).toBe(true);
  });
  it('accepts a bounded evidence-linked candidate', () => {
    expect(validateDiagnosis(samples, valid()).fallbackReason).toBe('none');
  });
  it('rejects invented evidence', () => {
    expect(validateDiagnosis(samples, { ...valid(), evidenceIds: ['invented'] }).fallbackReason).toBe('invalid-output');
  });
  it('rejects duplicate evidence IDs', () => {
    const id = snapshot(samples)[0].id;
    expect(validateDiagnosis(samples, { ...valid(), evidenceIds: [id, id] }).fallbackReason).toBe('invalid-output');
  });
  it('rejects severity overrides', () => {
    expect(validateDiagnosis(samples, { ...valid(), severity: 'healthy' }).diagnosis.severity).toBe('warning');
  });
  it('rejects unauthorized actions', () => {
    expect(validateDiagnosis(samples, { ...valid(), requiresApproval: false }).fallbackReason).toBe('invalid-output');
  });
  it('rejects empty output', () => {
    expect(validateDiagnosis(samples, null).fallbackReason).toBe('invalid-output');
  });
  it('rejects malformed JSON strings', () => {
    expect(validateDiagnosis(samples, '{oops').fallbackReason).toBe('invalid-output');
  });
  it('rejects unbounded text', () => {
    expect(validateDiagnosis(samples, { ...valid(), hypothesis: 'x'.repeat(601) }).fallbackReason).toBe('invalid-output');
  });
  it('falls back without telemetry', () => {
    expect(validateDiagnosis([], valid()).fallbackReason).toBe('missing-data');
  });
  it('falls back for non-finite telemetry', () => {
    const broken: Signal[] = [{ ...samples[0], cpu: Number.NaN }];
    expect(validateDiagnosis(broken, valid()).fallbackReason).toBe('missing-data');
  });
  it('preserves error precedence', () => {
    const errors = generateTelemetry('errors');
    expect(validateDiagnosis(errors, null).diagnosis.severity).toBe(analyze(errors).severity);
  });
  it('preserves CPU saturation precedence', () => {
    const cpu = generateTelemetry('saturation');
    expect(validateDiagnosis(cpu, null).diagnosis.severity).toBe(analyze(cpu).severity);
  });
  it('does not claim AI execution when falling back', () => {
    expect(validateDiagnosis(samples, null).diagnosis.mode).toBe('rule-based');
  });
});
