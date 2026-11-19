/** Deterministic, synthetic telemetry. This module makes NO AI or cloud-provider calls. */
export type Signal = { time: string; latency: number; errors: number; cpu: number; requests: number };
export const scenarios = ['healthy', 'latency', 'errors', 'saturation'] as const;
export type Scenario = (typeof scenarios)[number];
export type Severity = 'healthy' | 'warning' | 'critical';
export type Finding = { severity: Severity; title: string; evidence: string[]; hypothesis: string; nextStep: string };
const times = ['09:00','09:05','09:10','09:15','09:20','09:25','09:30','09:35','09:40','09:45','09:50','09:55'];
export function generateTelemetry(scenario: Scenario): Signal[] {
  return times.map((time, i) => {
    const late = i >= 6 ? i - 5 : 0;
    const baseline = { time, latency: 112 + (i % 4) * 9, errors: 0.2 + (i % 3) * 0.1, cpu: 35 + (i % 5) * 3, requests: 800 + (i % 4) * 65 };
    if (scenario === 'latency') return { ...baseline, latency: baseline.latency + late * 92, cpu: baseline.cpu + late * 6 };
    if (scenario === 'errors') return { ...baseline, errors: +(baseline.errors + late * 1.9).toFixed(1), requests: baseline.requests - late * 72 };
    if (scenario === 'saturation') return { ...baseline, cpu: Math.min(99, baseline.cpu + late * 12), latency: baseline.latency + late * 57 };
    return baseline;
  });
}
export const incidentThresholds = { errors: 5, cpu: 85, latency: 450 } as const;

export function analyze(samples: Signal[]): Finding {
  if (!samples.length) return { severity:'warning', title:'No telemetry available', evidence:['No samples were provided'], hypothesis:'Data collection may be unavailable.', nextStep:'Verify the telemetry source before drawing conclusions.' };
  const last = samples[samples.length - 1];
  const evidence = [`Latency ${last.latency} ms`, `Error rate ${last.errors.toFixed(1)}%`, `CPU ${last.cpu}%`];
  if (last.errors >= incidentThresholds.errors) return { severity:'critical', title:'Elevated request failures', evidence, hypothesis:'An upstream dependency or application failure may be affecting requests. This is a rule-based hypothesis, not a confirmed root cause.', nextStep:'Inspect application logs and dependency health; validate before rollback.' };
  if (last.cpu >= incidentThresholds.cpu) return { severity:'critical', title:'Compute saturation detected', evidence, hypothesis:'CPU pressure may contribute to request latency. Correlation does not prove causation.', nextStep:'Check workload changes, resource limits and recent deployments.' };
  if (last.latency >= incidentThresholds.latency) return { severity:'warning', title:'Response latency degradation', evidence, hypothesis:'Increased workload or slower dependencies could explain the observed latency.', nextStep:'Compare request traces and service dependency timings.' };
  return { severity:'healthy', title:'Services operating normally', evidence, hypothesis:'No configured incident thresholds are exceeded in this sample.', nextStep:'Continue monitoring. Thresholds are illustrative, not production SLOs.' };
}
