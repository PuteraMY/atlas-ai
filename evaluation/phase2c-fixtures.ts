import type { Signal } from '../src/engine';
import type { Evidence } from '../src/diagnostics';

type Metric = Evidence['metric'];
// Authored synthetic pilot. The candidate receives only samples, never this ID or label.
// Digits describe explicit sample values: 0 normal, 1 at threshold, 2 above threshold.
const inputs = [
  ['p01', '00122', '00012', '00000'], ['p02', '00012', '00122', '00000'],
  ['p03', '00122', '00000', '00012'], ['p04', '00012', '00000', '00122'],
  ['p05', '00000', '00122', '00012'], ['p06', '00000', '00012', '00122'],
  ['p07', '01012', '00122', '00000'], ['p08', '00000', '01000', '00122'],
  ['p09', '00000', '00012', '00000'], ['p10', '00122', '00000', '00000'],
  ['p11', '00012', '00012', '00000'], ['p12', '00122', '00012', '00122'],
  ['p13', '00000', '00012', '00012'], ['p14', '00120', '01000', '00000'],
  ['p15', '00000', '00000', '00000'], ['p16', '', '', ''],
  ['p17', '0012?', '00012', '00000'], ['p18', '00012', '00?12', '00000'],
  ['p19', '00000', '00000', '00001'], ['p20', '00012', '00122', '01222'],
] as const;
export const labels: Record<typeof inputs[number][0], Metric | 'monitor' | 'verify' | 'ambiguous'> = {
  p01: 'latency', p02: 'errors', p03: 'latency', p04: 'cpu', p05: 'errors', p06: 'cpu',
  p07: 'errors', p08: 'cpu', p09: 'errors', p10: 'latency', p11: 'ambiguous', p12: 'ambiguous',
  p13: 'ambiguous', p14: 'monitor', p15: 'monitor', p16: 'verify', p17: 'verify', p18: 'verify',
  p19: 'cpu', p20: 'cpu',
};
const value = (digit: string, levels: number[]) => levels[Number(digit)] ?? NaN;
export const fixtures = inputs.map(([id, latency, errors, cpu]) => ({
  id, samples: Array.from(latency, (digit, i): Signal => ({
    time: `14:${String(i * 4).padStart(2, '0')}`, requests: 650 + i * 13,
    latency: value(digit, [129, 450, 521]),
    errors: value(errors[i], [0.3, 5, 7.4]), cpu: value(cpu[i], [49, 85, 97]),
  })),
}));
