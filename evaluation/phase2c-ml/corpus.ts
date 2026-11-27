import type { Signal } from '../../src/engine';

// Fresh evaluation draws; keep the recovered training draw for comparability.
export const seeds = { train: 27183, calibration: 41357, holdout: 92683 } as const;
export type Split = keyof typeof seeds;
export type Episode = { id: string; family: string; samples: Signal[]; active: boolean[]; recovery: boolean[] };

export function random(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

const known = ['healthy', 'latency', 'errors', 'cpu', 'transient', 'mixed'] as const;
const novel = ['traffic-collapse', 'oscillating', 'benign-shift'] as const;

export function corpus(split: Split): Episode[] {
  const rng = random(seeds[split]);
  const noise = (scale: number) => (rng() + rng() - 1) * scale;
  const count = split === 'train' ? 48 : 16;
  return (split === 'holdout' ? [...known, ...novel] : known).flatMap(family =>
    Array.from({ length: count }, (_, i) => {
      const start = 6 + Math.floor(rng() * 5);
      const end = start + (family === 'transient' ? 1 + i % 2 : 4 + Math.floor(rng() * 5));
      const gain = 0.65 + rng() * 0.85;
      const base = [145 + noise(52), 0.7 + noise(0.55), 49 + noise(18), 930 + noise(250)];
      const normal = family === 'healthy' || family === 'benign-shift';
      const active: boolean[] = [];
      const recovery: boolean[] = [];
      const samples = Array.from({ length: 24 }, (_, t): Signal => {
        const load = Math.sin(t / 3 + i) * 0.65 + noise(0.65);
        let latency = base[0] + 35 * load + noise(34);
        let errors = base[1] + noise(0.65);
        let cpu = base[2] + 13 * load + noise(8);
        let requests = base[3] + 160 * load + noise(95);
        active.push(!normal && t >= start && t < end);
        recovery.push(!normal && t >= end && t < end + 3);
        const strength = (active[t] ? 0.65 + 0.35 * Math.min(1, (t - start) / 2) : recovery[t] ? (end + 3 - t) * 0.13 : 0) * gain;
        if (family === 'latency') latency += 310 * strength;
        if (family === 'errors') { errors += 6 * strength; requests -= 160 * strength; }
        if (family === 'cpu') { cpu += 43 * strength; latency += 155 * strength; }
        if (family === 'transient') latency += 430 * strength;
        if (family === 'mixed') { cpu += 30 * strength; errors += 3.8 * strength; latency += 200 * strength; }
        if (family === 'traffic-collapse') requests -= 570 * strength;
        if (family === 'oscillating') {
          latency += 230 * strength * (t % 2 ? 1 : -0.35);
          errors += 3 * strength * (t % 2 ? 0 : 1);
          requests -= 190 * strength * (t % 2 ? 0 : 1);
        }
        if (family === 'benign-shift' && t >= start) { requests += 270; cpu += 12; latency += 40; }
        return { time: `00:${String(t).padStart(2, '0')}`, latency: Math.max(0, latency), errors: Math.max(0, errors), cpu: Math.min(100, cpu), requests: Math.max(0, requests) };
      });
      return { id: `${split}/${family}/${i}`, family, samples, active, recovery };
    }));
}

// Current sample and two past samples; no forward padding or cross-episode windows.
export function features(samples: Signal[], t: number): number[] {
  return [t, t - 1, t - 2].flatMap(i => {
    const { latency, errors, cpu, requests } = samples[Math.max(i, 0)];
    return [latency, errors, cpu, requests];
  });
}
