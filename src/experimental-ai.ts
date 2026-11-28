import { predict } from '../evaluation/phase6a/ml/inference';
import { generateTelemetry, type Scenario } from './engine';

// Run the actual frozen Phase 6A model weights on a reproducible synthetic replay.
// This does not qualify the models for operational incident diagnosis.
export function runExperimentalAI(scenario: Scenario) {
  const frames = generateTelemetry(scenario).map((sample) => ({
    ...sample,
    time: `2034-01-01T${sample.time}:00.000Z`,
  }));
  return (['ml', 'dl', 'fusion'] as const).map((arm) => ({
    arm,
    result: predict(frames, arm),
  }));
}
