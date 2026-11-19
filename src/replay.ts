import { analyze, incidentThresholds, type Scenario, type Severity, type Signal } from './engine';
import type { Evidence } from './diagnostics';
import type { DiagnosisResponse } from './diagnosis-contract';

export type Metric = Evidence['metric'];
export const metricLabels = {
  latency: ['Latency', 'Latensi'], errors: ['Error rate', 'Kadar ralat'], cpu: ['CPU utilization', 'Penggunaan CPU'],
} as const;
export const scenarioLabels = {
  healthy: ['Healthy baseline', 'Keadaan normal'], errors: ['Error surge', 'Lonjakan ralat'],
  latency: ['Latency spike', 'Lonjakan latensi'], saturation: ['CPU saturation', 'Ketepuan CPU'],
} as const;
const severityLabels = {
  healthy: ['Healthy', 'Normal'], warning: ['Warning', 'Amaran'], critical: ['Critical', 'Kritikal'],
} as const;
export function severityLabel(severity: Severity, ms: boolean) { return severityLabels[severity][ms ? 1 : 0]; }
export function metricLabel(metric: Metric, ms: boolean) { return metricLabels[metric][ms ? 1 : 0]; }
export function metricValue(metric: Metric, value: number) {
  return metric === 'latency' ? `${value} ms` : `${Number(value.toFixed(1))}%`;
}

export function storyMetric(scenario: Scenario): Metric {
  if (scenario === 'saturation') return 'cpu';
  return scenario === 'latency' ? 'latency' : 'errors';
}

export function timeline(samples: Signal[], metric: Metric) {
  if (!samples.length) return [];
  const firstCrossing = samples.findIndex(sample => sample[metric] >= incidentThresholds[metric]);
  const events: { index: number; kind: 'initial' | 'crossing' | 'latest' }[] = [{ index: 0, kind: 'initial' }];
  if (firstCrossing >= 0) events.push({ index: firstCrossing, kind: 'crossing' });
  if (samples.length > 1) events.push({ index: samples.length - 1, kind: 'latest' });
  return events.map(event => ({ ...event, sample: samples[event.index], severity: analyze([samples[event.index]]).severity }));
}

// Translate only application-owned findings. Retain unfamiliar source text verbatim.
const findingsMs: Record<string, [string, string, string]> = {
  'Services operating normally': ['Perkhidmatan beroperasi seperti biasa', 'Tiada ambang insiden dilampaui dalam sampel ini.', 'Teruskan pemantauan. Ambang ini adalah untuk demonstrasi.'],
  'Elevated request failures': ['Kegagalan permintaan meningkat', 'Kegagalan aplikasi atau kebergantungan huluan mungkin menjejaskan permintaan. Punca sebenar belum disahkan.', 'Semak log aplikasi dan kesihatan kebergantungan sebelum mempertimbangkan pengembalian versi.'],
  'Response latency degradation': ['Masa respons meningkat', 'Peningkatan beban kerja atau kebergantungan yang lebih perlahan mungkin menerangkan latensi ini.', 'Bandingkan surihan permintaan dan masa respons kebergantungan perkhidmatan.'],
  'Compute saturation detected': ['Ketepuan pengkomputeran dikesan', 'Tekanan CPU mungkin menyumbang kepada latensi. Korelasi sahaja tidak membuktikan sebab.', 'Semak perubahan beban kerja, had sumber dan pelaksanaan terkini.'],
};
const checksMs = {
  'compare-traces': 'Bandingkan surihan permintaan untuk mengenal pasti kebergantungan yang perlahan dalam tempoh ini.',
  'inspect-errors': 'Semak permintaan gagal mengikut kod status dan kebergantungan huluan.',
  'inspect-workload': 'Bandingkan perubahan beban kerja dengan penggunaan CPU dalam tempoh ini.',
};
export function displayFinding(response: DiagnosisResponse, ms: boolean) {
  const finding = response.result.diagnosis;
  const translation = ms ? findingsMs[finding.title] : undefined;
  return {
    title: translation?.[0] ?? finding.title,
    hypothesis: translation?.[1] ?? finding.hypothesis,
    nextStep: ms && response.selection ? checksMs[response.selection.check] : translation?.[2] ?? finding.nextStep,
    uncertainty: ms && finding.uncertainty === 'Rule-based hypothesis only; not a verified root cause.'
      ? 'Hipotesis berdasarkan peraturan. Punca sebenar belum disahkan.' : finding.uncertainty,
  };
}
