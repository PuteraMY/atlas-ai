import type { DiagnosisResponse } from '../src/diagnosis-contract';
import { assessScenario, isDiagnosisResponse } from '../src/diagnosis-contract';
import type { Evidence } from '../src/diagnostics';
import { generateTelemetry, incidentThresholds, type Scenario, type Severity } from '../src/engine';

type Check = NonNullable<DiagnosisResponse['selection']>['check'];
type Metric = Evidence['metric'];
type Label = { severity: Severity; primary: Metric | null; nextStep: RegExp };

// Fixture labels are specified independently of analyze() and the injected selector.
// Both arms are graded on the actual investigation text delivered to the dashboard.
const labels: Record<Scenario, Label> = {
  healthy: { severity: 'healthy', primary: null, nextStep: /\bcontinue monitoring\b/i },
  latency: { severity: 'warning', primary: 'latency', nextStep: /\brequest traces\b/i },
  errors: { severity: 'critical', primary: 'errors', nextStep: /\b(application logs|failed requests)\b/i },
  saturation: { severity: 'critical', primary: 'cpu', nextStep: /\bworkload changes\b/i },
};
const checkMetric: Record<Check, Metric> = {
  'compare-traces': 'latency', 'inspect-errors': 'errors', 'inspect-workload': 'cpu',
};

export function grade(scenario: Scenario, response: DiagnosisResponse) {
  const last = generateTelemetry(scenario).at(-1)!;
  const { diagnosis, evidence } = response.result;
  const label = labels[scenario];
  const ids = diagnosis.evidenceIds;
  const metrics = Object.keys(incidentThresholds) as Metric[];
  const citationsValid = response.scenario === scenario && evidence.length === metrics.length
    && new Set(evidence.map(e => e.metric)).size === metrics.length
    && evidence.every(e => metrics.includes(e.metric) && e.source === 'synthetic-telemetry'
      && e.id === `synthetic:${e.metric}:${last.time}` && e.observedAt === last.time
      && e.value === last[e.metric] && e.unit === (e.metric === 'latency' ? 'ms' : '%'))
    && ids.length > 0 && new Set(ids).size === ids.length
    && ids.every(id => evidence.some(e => e.id === id))
    && (!response.selection || ids.includes(response.selection.evidenceId));
  const cited = evidence.filter(e => ids.includes(e.id));
  const findingGrounded = label.primary === null
    ? cited.length === metrics.length && cited.every(e => e.value < incidentThresholds[e.metric])
    : cited.some(e => e.metric === label.primary && e.value >= incidentThresholds[e.metric]);
  const selected = response.selection;
  const selectionGrounded = selected
    ? cited.some(e => e.id === selected.evidenceId && e.metric === checkMetric[selected.check]
      && e.value >= incidentThresholds[e.metric])
    : diagnosis.mode === 'rule-based';

  return {
    citationsValid,
    grounded: citationsValid && findingGrounded && selectionGrounded && diagnosis.severity === label.severity,
    relevant: label.nextStep.test(diagnosis.nextStep) && (!selected || checkMetric[selected.check] === label.primary),
    contractValid: isDiagnosisResponse(response, assessScenario({ scenario })) && diagnosis.requiresApproval === true,
  };
}
