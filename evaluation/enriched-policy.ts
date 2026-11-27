export type EnrichedMetric = 'offered' | 'accepted' | 'completed' | 'failed' | 'timeouts' | 'depth' | 'saturation';

export type EnrichedReading = {
  readonly value: number | null;
  readonly sampledAt: number | null;
  readonly availableAt: number | null;
  readonly source: 'observed' | 'simulated' | 'missing';
};

/** Counts describe one interval; depth is a queue size and saturation is a fraction in [0, 1]. */
export type EnrichedSample = Readonly<Record<EnrichedMetric, EnrichedReading>>;

export type EnrichedPolicyOptions = {
  /** Explicit decision cutoff, in the same time units as the readings. */
  readonly asOf: number;
  readonly maxAge: number;
  readonly allowSimulated?: boolean;
};

export type EnrichedInvestigation = 'inspect-admission' | 'inspect-backlog' | 'inspect-failures' | 'inspect-timeouts';
type UsableReading = { value: number; sampledAt: number; availableAt: number; source: 'observed' | 'simulated' };
export type EnrichedEvidence = Readonly<UsableReading & { metric: EnrichedMetric }>;
export type EnrichedCandidate = {
  readonly investigation: EnrichedInvestigation;
  readonly score: number;
  readonly evidence: readonly EnrichedEvidence[];
};
export type EnrichedIssue = {
  readonly reason: 'missing' | 'invalid' | 'unavailable' | 'stale' | 'simulated-disabled' | 'incomparable' | 'accepted-exceeds-offered';
  readonly metrics: readonly EnrichedMetric[];
};
export type EnrichedAssessment = {
  readonly decision:
    | { readonly kind: 'investigate'; readonly candidate: EnrichedCandidate }
    | { readonly kind: 'monitor' }
    | { readonly kind: 'abstain'; readonly reason: 'invalid-options' | 'contradiction' | 'ambiguous' | 'insufficient-evidence' };
  /** Supported candidates, best first. Display order does not resolve a tie. */
  readonly candidates: readonly EnrichedCandidate[];
  readonly evidence: readonly EnrichedEvidence[];
  readonly issues: readonly EnrichedIssue[];
};

const metrics: readonly EnrichedMetric[] = ['offered', 'accepted', 'completed', 'failed', 'timeouts', 'depth', 'saturation'];
const comparable = (a: EnrichedEvidence, b: EnrichedEvidence) => a.sampledAt === b.sampledAt && a.source === b.source;

/** Pure offline policy. Investigation IDs describe read-only checks, not executable actions. */
export function assessEnrichedPolicy(sample: EnrichedSample, options: EnrichedPolicyOptions): EnrichedAssessment {
  const { asOf, maxAge, allowSimulated } = options;
  if (!Number.isFinite(asOf) || !Number.isFinite(maxAge) || maxAge < 0) {
    return { decision: { kind: 'abstain', reason: 'invalid-options' }, candidates: [], evidence: [], issues: [] };
  }

  const issues: EnrichedIssue[] = [];
  const evidence: EnrichedEvidence[] = [];
  const usable = new Map<EnrichedMetric, EnrichedEvidence>();
  for (const metric of metrics) {
    const reading = sample[metric];
    const reject = (reason: EnrichedIssue['reason']) => issues.push({ reason, metrics: [metric] });
    if (!reading || reading.source === 'missing') { reject('missing'); continue; }
    const { value, sampledAt, availableAt, source } = reading;
    if (source !== 'observed' && source !== 'simulated') { reject('invalid'); continue; }
    if (value === null || sampledAt === null || availableAt === null) { reject('missing'); continue; }
    if (!Number.isFinite(value) || value < 0 || (metric === 'saturation' && value > 1)
      || !Number.isFinite(sampledAt) || !Number.isFinite(availableAt) || availableAt < sampledAt) {
      reject('invalid'); continue;
    }
    if (availableAt > asOf) { reject('unavailable'); continue; }
    if (asOf - sampledAt > maxAge) { reject('stale'); continue; }
    if (source === 'simulated' && allowSimulated !== true) { reject('simulated-disabled'); continue; }
    const entry = { metric, value, sampledAt, availableAt, source };
    evidence.push(entry);
    usable.set(metric, entry);
  }

  const candidates: EnrichedCandidate[] = [];
  const result = (decision: EnrichedAssessment['decision']): EnrichedAssessment => ({ decision, candidates, evidence, issues });
  const pair = (left: EnrichedMetric, right: EnrichedMetric) => {
    const a = usable.get(left);
    const b = usable.get(right);
    if (!a || !b) return;
    if (comparable(a, b)) return [a, b] as const;
    issues.push({ reason: 'incomparable', metrics: [left, right] });
  };
  const add = (investigation: EnrichedInvestigation, primary: readonly EnrichedEvidence[], corroboration?: EnrichedEvidence) => {
    candidates.push({ investigation, score: corroboration ? 2 : 1, evidence: corroboration ? [...primary, corroboration] : primary });
  };

  const admission = pair('offered', 'accepted');
  if (admission && admission[1].value > admission[0].value) {
    issues.push({ reason: 'accepted-exceeds-offered', metrics: ['offered', 'accepted'] });
    return result({ kind: 'abstain', reason: 'contradiction' });
  }
  const saturation = usable.get('saturation');
  const pressure = (reading: EnrichedEvidence) => saturation && comparable(reading, saturation) && saturation.value >= 0.9
    ? saturation : undefined;
  if (admission && admission[0].value > admission[1].value) add('inspect-admission', admission, pressure(admission[0]));

  const flow = pair('accepted', 'completed');
  const depth = usable.get('depth');
  // Completions can exceed admissions while an existing queue drains.
  if (flow && flow[0].value > flow[1].value && depth && depth.value > 0 && comparable(flow[0], depth)) {
    add('inspect-backlog', [...flow, depth], pressure(depth));
  }
  for (const [metric, investigation] of [['failed', 'inspect-failures'], ['timeouts', 'inspect-timeouts']] as const) {
    const reading = usable.get(metric);
    if (reading && reading.value > 0) add(investigation, [reading]);
  }

  const observed = (candidate: EnrichedCandidate) => Number(candidate.evidence[0].source === 'observed');
  const compare = (a: EnrichedCandidate, b: EnrichedCandidate) => observed(b) - observed(a) || b.score - a.score;
  candidates.sort(compare);
  const [first, second] = candidates;
  if (first) return result(second && compare(first, second) === 0
    ? { kind: 'abstain', reason: 'ambiguous' }
    : { kind: 'investigate', candidate: first });

  const coherent = evidence.length === metrics.length && evidence.every(entry => comparable(entry, evidence[0]));
  // Unexplained pressure is not a clean bill of health.
  if (coherent && flow && flow[0].value <= flow[1].value && depth?.value === 0 && saturation && saturation.value < 0.9) {
    return result({ kind: 'monitor' });
  }
  return result({ kind: 'abstain', reason: 'insufficient-evidence' });
}
