import { describe, it, expect } from 'vitest';
import { generateTelemetry, analyze } from './engine';
describe('ATLAS deterministic incident engine', () => {
  it('generates repeatable healthy samples', () => { expect(generateTelemetry('healthy')).toEqual(generateTelemetry('healthy')); expect(analyze(generateTelemetry('healthy')).severity).toBe('healthy'); });
  it('detects error spike', () => expect(analyze(generateTelemetry('errors')).title).toBe('Elevated request failures'));
  it('detects CPU saturation', () => expect(analyze(generateTelemetry('saturation')).title).toBe('Compute saturation detected'));
  it('detects latency degradation', () => expect(analyze(generateTelemetry('latency')).title).toBe('Response latency degradation'));
  it('handles missing telemetry', () => expect(analyze([]).title).toBe('No telemetry available'));
});
