import type { Signal } from '../../src/engine';
import { metrics, type Metric } from '../m3e/history';
import { receive, type Input, type Point } from './evidence';

// Legacy minute frames have no date. Translate UTC minutes around noon, preserving every in-window gap.
export function bridge(input: Input) {
  const { decisionMs, points } = receive(input);
  const origin = Math.floor((decisionMs ?? 0) / 60000);
  function clock(minute: number) {
    const relative = minute - origin + 720;
    if (relative < 0 || relative >= 1440) return null;
    return [Math.floor(relative / 60), relative % 60].map(v => String(v).padStart(2, '0')).join(':');
  }
  const buckets = new Map<number, Partial<Record<Metric, Point>>>();
  for (const p of points) {
    const minute = Math.floor(p.observedMs / 60000);
    if (!clock(minute)) continue;
    const cells = buckets.get(minute) ?? {};
    const previous = cells[p.metric];
    if (!previous || p.observedMs > previous.observedMs) cells[p.metric] = p;
    buckets.set(minute, cells);
  }
  const refs = new Map<string, Point>();
  const samples = [...buckets].sort(([a], [b]) => a - b).slice(-4).map(([minute, cells]) => {
    const time = clock(minute)!;
    const sample: Signal = { time, requests: NaN, latency: NaN, cpu: NaN, errors: NaN };
    for (const metric of metrics) {
      const p = cells[metric];
      if (p && p.value !== null) {
        sample[metric] = p.value;
        refs.set(`synthetic:${metric}:${time}`, p);
      }
    }
    return sample;
  });
  return { samples, refs, schedule: { decisionAt: decisionMs === null ? null : '12:00',
    expectedLatestAt: decisionMs === null ? null : clock(Math.floor(origin / 5) * 5), intervalMinutes: 5 } };
}
