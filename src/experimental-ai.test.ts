import { expect, it } from 'vitest';
import { runExperimentalAI } from './experimental-ai';

it('executes frozen ML and neural weights on valid synthetic five-minute samples', () => {
  for (const scenario of ['healthy', 'latency', 'errors', 'saturation'] as const) {
    const scores = runExperimentalAI(scenario);
    expect(scores.map(score => score.arm)).toEqual(['ml', 'dl', 'fusion']);
    for (const score of scores) {
      expect(score.result.probability).not.toBeNull();
      expect(score.result.probability!).toBeGreaterThanOrEqual(0);
      expect(score.result.probability!).toBeLessThanOrEqual(1);
      expect(['alert', 'clear']).toContain(score.result.decision);
      expect(score.result.explanation?.effects).toHaveLength(4);
    }
  }
});

it('reproduces the same model results for the same replay and responds to changed telemetry', () => {
  expect(runExperimentalAI('errors')).toEqual(runExperimentalAI('errors'));
  expect(runExperimentalAI('healthy').map(x => x.result.probability))
    .not.toEqual(runExperimentalAI('errors').map(x => x.result.probability));
});
