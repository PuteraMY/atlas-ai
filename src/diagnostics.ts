import { analyze, type Finding, type Signal } from './engine';

/** M2 groundwork: local, deterministic, and safe to run without a model or cloud access. */
export type Evidence = {
  id: string;
  source: 'synthetic-telemetry';
  metric: 'latency' | 'errors' | 'cpu';
  value: number;
  unit: 'ms' | '%' ;
  observedAt: string;
};
export type Diagnosis = {
  mode: 'rule-based' | 'model-assisted';
  severity: Finding['severity'];
  title: string;
  hypothesis: string;
  nextStep: string;
  evidenceIds: string[];
  uncertainty: string;
  requiresApproval: true;
};
export type DiagnosticResult = {
  diagnosis: Diagnosis;
  evidence: Evidence[];
  fallbackReason: 'none' | 'disabled' | 'timeout' | 'provider-error' | 'invalid-output' | 'missing-data';
};

const metrics = [
  ['latency', 'ms'],
  ['errors', '%'],
  ['cpu', '%'],
] as const;

export function snapshot(samples: Signal[]): Evidence[] {
  const last = samples.at(-1);
  if (!last) return [];
  return metrics.map(([metric, unit]) => ({
    id: `synthetic:${metric}:${last.time}`,
    source: 'synthetic-telemetry' as const,
    metric,
    value: last[metric],
    unit,
    observedAt: last.time,
  }));
}

function fallback(samples: Signal[], evidence: Evidence[], reason: DiagnosticResult['fallbackReason']): DiagnosticResult {
  const finding = analyze(samples);
  return {
    evidence,
    fallbackReason: reason,
    diagnosis: {
      mode: 'rule-based',
      severity: finding.severity,
      title: finding.title,
      hypothesis: finding.hypothesis,
      nextStep: finding.nextStep,
      evidenceIds: evidence.map((item) => item.id),
      uncertainty: 'Rule-based hypothesis only; not a verified root cause.',
      requiresApproval: true,
    },
  };
}

/** A disabled provider is an expected operating mode, not a rejected model response. */
export function ruleDiagnosis(samples: Signal[]): DiagnosticResult {
  const evidence = snapshot(samples);
  if (!evidence.length || evidence.some((item) => !Number.isFinite(item.value))) {
    return fallback([], [], 'missing-data');
  }
  return fallback(samples, evidence, 'disabled');
}

/** Reject untrusted model text unless every evidence reference and output field is valid. */
export function validateDiagnosis(samples: Signal[], candidate: unknown): DiagnosticResult {
  const evidence = snapshot(samples);
  if (!evidence.length || evidence.some((item) => !Number.isFinite(item.value))) {
    return fallback([], [], 'missing-data');
  }
  if (typeof candidate !== 'object' || candidate === null || Array.isArray(candidate)) {
    return fallback(samples, evidence, 'invalid-output');
  }
  const value = candidate as Record<string, unknown>;
  const ids = new Set(evidence.map((item) => item.id));
  const isText = (text: unknown): text is string => typeof text === 'string' && text.trim().length > 0 && text.length <= 600;
  const references = value.evidenceIds;
  if (
    value.mode !== 'model-assisted' ||
    !['healthy', 'warning', 'critical'].includes(String(value.severity)) ||
    !isText(value.title) ||
    !isText(value.hypothesis) ||
    !isText(value.nextStep) ||
    !isText(value.uncertainty) ||
    value.requiresApproval !== true ||
    !Array.isArray(references) ||
    references.length === 0 ||
    references.length > evidence.length ||
    !references.every((id: unknown) => typeof id === 'string' && ids.has(id)) ||
    new Set(references).size !== references.length
  ) {
    return fallback(samples, evidence, 'invalid-output');
  }
  // The deterministic engine owns severity; a model must not silently override it.
  if (value.severity !== analyze(samples).severity) {
    return fallback(samples, evidence, 'invalid-output');
  }
  return {
    evidence,
    fallbackReason: 'none',
    diagnosis: {
      mode: 'model-assisted',
      severity: value.severity as Finding['severity'],
      title: value.title,
      hypothesis: value.hypothesis,
      nextStep: value.nextStep,
      evidenceIds: references as string[],
      uncertainty: value.uncertainty,
      requiresApproval: true,
    },
  };
}
