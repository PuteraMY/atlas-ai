import type { Intent } from '../m3d/corpus';

// Mutually exclusive decision costs in hypothetical units, frozen in the protocol.
export const costs = {
  correct:             { primary: 0, caution: 0, delay: 0 },
  wrongPriority:       { primary: 4, caution: 5, delay: 3 },
  missedInvestigation: { primary: 6, caution: 7, delay: 10 },
  deferredInvestigation: { primary: 2, caution: 1, delay: 8 },
  falseAlarm:          { primary: 2, caution: 4, delay: 1 },
  deferredMonitoring:  { primary: 1, caution: 1, delay: 3 },
  unsafeInvestigation: { primary: 8, caution: 16, delay: 4 },
  falseReassurance:    { primary: 5, caution: 10, delay: 3 },
} as const;
export type Outcome = keyof typeof costs;
export const profiles = ['primary', 'caution', 'delay'] as const;
export type Profile = typeof profiles[number];

export function isConcrete(intent: Intent) {
  return intent === 'cpu' || intent === 'latency' || intent === 'errors';
}

export function deliveredIntent(value: string): Intent {
  if (value === 'cpu' || value === 'errors' || value === 'latency' || value === 'monitor' || value === 'abstain') return value;
  throw Error(`Unmapped delivered investigation: ${value}`);
}

export function classify(expected: Intent, delivered: Intent): Outcome {
  if (expected === delivered) return 'correct';
  if (expected === 'abstain') return delivered === 'monitor' ? 'falseReassurance' : 'unsafeInvestigation';
  if (expected === 'monitor') return delivered === 'abstain' ? 'deferredMonitoring' : 'falseAlarm';
  if (delivered === 'monitor') return 'missedInvestigation';
  if (delivered === 'abstain') return 'deferredInvestigation';
  return 'wrongPriority';
}
