import { ruleDiagnosis, validateDiagnosis, type DiagnosticResult } from './diagnostics';
import { generateTelemetry, incidentThresholds, scenarios, type Scenario, type Signal } from './engine';

export const diagnosisPath = '/api/diagnose';
export type DiagnosisRequest = { scenario: Scenario };
const checks = {
  'compare-traces': { metric: 'latency', text: 'Compare request traces for slow dependencies in this window.' },
  'inspect-errors': { metric: 'errors', text: 'Review failed requests by status code and upstream dependency.' },
  'inspect-workload': { metric: 'cpu', text: 'Compare workload changes with CPU utilization in this window.' },
} as const;
type Selection = { check: keyof typeof checks; evidenceId: string };
export type Assessment = { result: DiagnosticResult; selection?: Selection };
export type DiagnosisResponse = DiagnosisRequest & Assessment;
export type DiagnosisError = { error: 'method' | 'media-type' | 'too-large' | 'invalid-request' };

export function isDiagnosisRequest(value: unknown): value is DiagnosisRequest {
  return typeof value === 'object' && value !== null && Object.keys(value).length === 1
    && Object.hasOwn(value, 'scenario') && 'scenario' in value
    && scenarios.some((scenario) => scenario === value.scenario);
}

export function assessScenario({ scenario }: DiagnosisRequest): DiagnosisResponse {
  return { scenario, result: ruleDiagnosis(generateTelemetry(scenario)) };
}

// Model output selects a read-only check. Only application-owned text reaches the UI.
export function selectInvestigation(samples: Signal[], baseline: DiagnosticResult, candidate: unknown): Assessment | undefined {
  if (typeof candidate !== 'object' || candidate === null || Object.keys(candidate).length !== 2
    || !Object.hasOwn(candidate, 'check') || !('check' in candidate) || typeof candidate.check !== 'string' || !Object.hasOwn(checks, candidate.check)
    || !Object.hasOwn(candidate, 'evidenceId') || !('evidenceId' in candidate) || typeof candidate.evidenceId !== 'string') return;
  const check = candidate.check as keyof typeof checks;
  const { metric, text } = checks[check];
  const evidence = baseline.evidence.find(item => item.id === candidate.evidenceId);
  if (!evidence || evidence.metric !== metric || evidence.value < incidentThresholds[metric]) return;
  const result = validateDiagnosis(samples, {
    ...baseline.diagnosis,
    mode: 'model-assisted',
    nextStep: text,
  });
  if (result.diagnosis.mode === 'model-assisted') {
    return { selection: { check, evidenceId: evidence.id }, result };
  }
}

export function applySelection(baseline: DiagnosisResponse, candidate: unknown): DiagnosisResponse | undefined {
  const selected = selectInvestigation(generateTelemetry(baseline.scenario), baseline.result, candidate);
  if (selected) return { scenario: baseline.scenario, ...selected };
}

export function fallbackResponse(baseline: DiagnosisResponse, reason: 'timeout' | 'provider-error' | 'invalid-output'): DiagnosisResponse {
  return { scenario: baseline.scenario, result: { ...baseline.result, fallbackReason: reason } };
}

// Check values as well as citations: all four scenarios share observation times and IDs.
function matchesCanonical(value: unknown, expected: unknown): boolean {
  if (Object.is(value, expected)) return true;
  if (typeof value !== 'object' || value === null || typeof expected !== 'object' || expected === null
    || Array.isArray(value) !== Array.isArray(expected)) return false;
  const fields = Object.entries(expected);
  return Object.keys(value).length === fields.length && fields.every(([key, field]) =>
    Object.hasOwn(value, key) && matchesCanonical((value as Record<string, unknown>)[key], field));
}

export function isDiagnosisResponse(value: unknown, expected: DiagnosisResponse): value is DiagnosisResponse {
  if (typeof value !== 'object' || value === null) return false;
  if ('selection' in value) {
    const assisted = applySelection(expected, value.selection);
    return assisted !== undefined && matchesCanonical(value, assisted);
  }
  if (!('result' in value) || typeof value.result !== 'object' || !value.result || !('fallbackReason' in value.result)) return false;
  const reason = value.result.fallbackReason;
  if (reason === 'timeout' || reason === 'provider-error' || reason === 'invalid-output') {
    return matchesCanonical(value, fallbackResponse(expected, reason));
  }
  return matchesCanonical(value, expected);
}
