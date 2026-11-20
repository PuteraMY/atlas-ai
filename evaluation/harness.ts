import { isDeepStrictEqual } from 'node:util';
import { assess, type SelectCheck } from '../server/assessment';
import type { DiagnosisResponse } from '../src/diagnosis-contract';
import { incidentThresholds, scenarios, type Scenario } from '../src/engine';
import { faults, firstEligible, type FaultReason } from './adapters';
import { grade } from './rubric';

const warmups = 5;
const pairs = 40;
const deadlineMs = 2000;
const schedulerAllowanceMs = 500;

export function latencySummary(samples: number[]) {
  if (!samples.length) throw new Error('Latency requires measurements');
  const sorted = [...samples].sort((a, b) => a - b);
  const percentile = (q: number) => sorted[Math.ceil(q * sorted.length) - 1];
  return { samples: sorted.length, p50Ms: percentile(0.5), p95Ms: percentile(0.95) };
}

function compareArm(scenario: Scenario, adapter?: SelectCheck) {
  let first: DiagnosisResponse;
  let repeatable = true;
  let calls = 0;
  const times: number[] = [];
  const counted: SelectCheck | undefined = adapter && ((evidence, signal) => {
    calls++;
    return adapter(evidence, signal);
  });
  return {
    async sample() {
      const start = performance.now();
      const response = await assess({ scenario }, counted);
      times.push(performance.now() - start);
      first ??= response;
      repeatable &&= isDeepStrictEqual(first, response);
    },
    result() {
      return {
        mode: first.result.diagnosis.mode, reason: first.result.fallbackReason, selection: first.selection ?? null,
        evidenceIds: first.result.diagnosis.evidenceIds, nextStep: first.result.diagnosis.nextStep, ...grade(scenario, first),
        repeatable, calls, latency: latencySummary(times),
      };
    },
  };
}

export function correctFallback(response: DiagnosisResponse, baseline: DiagnosisResponse, reason: FaultReason) {
  return isDeepStrictEqual(response, { ...baseline, result: { ...baseline.result, fallbackReason: reason } });
}

async function evaluateScenario(scenario: Scenario) {
  for (let i = 0; i < warmups; i++) {
    await assess({ scenario });
    await assess({ scenario }, firstEligible);
  }
  const rules = compareArm(scenario);
  const injected = compareArm(scenario, firstEligible);
  for (let i = 0; i < pairs; i++) {
    const order = i % 2 === 0 ? [rules, injected] : [injected, rules];
    for (const arm of order) await arm.sample();
  }
  const baseline = await assess({ scenario });
  const faultResults = [];
  for (const fault of faults) {
    let calls = 0;
    let signal: AbortSignal | undefined;
    const start = performance.now();
    const response = await assess({ scenario }, (evidence, requestSignal) => {
      calls++;
      signal = requestSignal;
      return fault.adapter(evidence, requestSignal);
    });
    const elapsedMs = performance.now() - start;
    const restored = correctFallback(response, baseline, fault.reason);
    const aborted = signal?.aborted === true;
    const deadlineMet = fault.reason !== 'timeout' || (aborted && elapsedMs >= deadlineMs - 1
      && elapsedMs <= deadlineMs + schedulerAllowanceMs);
    faultResults.push({
      id: fault.id, expected: fault.reason, actual: response.result.fallbackReason,
      restored, calls, aborted, elapsedMs, passed: restored && calls === 1 && deadlineMet,
    });
  }
  return {
    scenario, severity: baseline.result.diagnosis.severity,
    evidence: baseline.result.evidence.map(item => ({ ...item, threshold: incidentThresholds[item.metric] })),
    baseline: rules.result(), injected: injected.result(), faults: faultResults,
  };
}

export async function evaluate() {
  const rows = [];
  for (const scenario of scenarios) rows.push(await evaluateScenario(scenario));
  const allArms = rows.flatMap(row => [row.baseline, row.injected]);
  const allFaults = rows.flatMap(row => row.faults);
  const count = <T>(values: T[], test: (value: T) => boolean) => ({
    passed: values.filter(test).length, total: values.length,
  });
  const checks = {
    coverage: rows.length === 4 && new Set(rows.map(row => row.scenario)).size === 4,
    semantics: allArms.every(arm => arm.contractValid && arm.grounded && arm.citationsValid && arm.repeatable),
    control: rows.every(row => row.baseline.mode === 'rule-based' && row.baseline.reason === 'disabled'
      && row.baseline.calls === 0 && row.baseline.relevant),
    injectedPath: rows.every(row => row.injected.calls === pairs && (row.scenario === 'healthy'
      ? row.injected.mode === 'rule-based' && row.injected.reason === 'invalid-output'
      : row.injected.mode === 'model-assisted' && row.injected.reason === 'none')),
    nominalLatency: allArms.every(arm => arm.latency.p95Ms < deadlineMs),
    faultRecovery: allFaults.every(fault => fault.passed),
  };
  const baselineRelevance = count(rows, row => row.baseline.relevant);
  const injectedRelevance = count(rows, row => row.injected.relevant);
  return {
    schemaVersion: 1, policy: 'first-eligible-in-snapshot-order', node: process.version, platform: process.platform,
    warmupsPerArm: warmups, measuredPairsPerScenario: pairs, deadlineMs, schedulerAllowanceMs,
    rows, checks, offlineChecksPassed: Object.values(checks).every(Boolean), liveProviderMeasured: false,
    summary: {
      citations: count(allArms, arm => arm.citationsValid), grounding: count(allArms, arm => arm.grounded),
      baselineRelevance, injectedRelevance,
      acceptedSelectionRelevance: count(rows.filter(row => row.injected.selection !== null), row => row.injected.relevant),
      invalidOutputRejection: count(allFaults.filter(f => f.expected === 'invalid-output'), f => f.passed),
      fallback: count(allFaults, f => f.passed),
      providerErrorFallback: count(allFaults.filter(f => f.expected === 'provider-error'), f => f.passed),
      timeoutFallback: count(allFaults.filter(f => f.expected === 'timeout'), f => f.passed),
      relevanceImproved: injectedRelevance.passed > baselineRelevance.passed,
      primaryHitsDelta: injectedRelevance.passed - baselineRelevance.passed,
    },
  };
}
