import type { Lane, Samples } from './temporal-selector';

export const cuts = [300, 5, 80] as const;
export const splitSpec = {
  train: { seed: 41051, perFamily: 500 },
  calibration: { seed: 42051, perFamily: 150 },
  development: { seed: 43051, perFamily: 200 },
  shift: { seed: 44051, perFamily: 250 },
} as const;
export type Split = keyof typeof splitSpec;
const nominal = ['lead', 'persistent-decoy', 'delayed', 'missing', 'single', 'conflict', 'recovery', 'spike', 'healthy'] as const;
const shifted = ['late-crossover', 'oscillating-decoy', 'dropout-burst', 'unresolved-handoff', 'raised-background'] as const;
type Family = typeof nominal[number] | typeof shifted[number];
export type Episode = { id: string; family: Family; target: Lane | null; samples: Samples };

export function random(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

export function corpus(split: Split): Episode[] {
  const { seed, perFamily } = splitSpec[split];
  const rng = random(seed);
  const uniform = (lo: number, hi: number) => lo + (hi - lo) * rng();
  const int = (lo: number, hi: number) => Math.floor(uniform(lo, hi + 1));
  const families = split === 'shift' ? shifted : nominal;
  return families.flatMap(family => Array.from({ length: perFamily }, (_, i): Episode => {
    // Draw the causal lane and investigation intent before rendering any observations.
    // A nuisance lane can breach longer or harder than the causal lane. Neither labels
    // nor family identifiers are inputs to a model, and labels survive masking/noise.
    const cause = int(0, 2) as Lane;
    const decoy = ((cause + int(1, 2)) % 3) as Lane;
    const target = ['conflict', 'recovery', 'spike', 'healthy', 'unresolved-handoff', 'raised-background'].includes(family) ? null : cause;
    const length = int(10, 14);
    const onset = int(3, 6);
    const amplitude = uniform(.09, .32);
    const nuisance = uniform(.07, .27);
    const offsets = cuts.map(() => uniform(-.46, -.17));
    const maskLane = rng() < .55 ? cause : decoy;
    const maskStart = length - int(2, 6);
    const missingLast = rng() < .15;
    const phase = uniform(0, Math.PI * 2);
    const samples: Samples = Array.from({ length }, (_, t) => cuts.map((cut, j) => {
      const fromEnd = length - 1 - t;
      let z = offsets[j] + uniform(-.045, .045) + .04 * Math.sin(phase + t * .65);
      if (j === cause && t >= onset) {
        if (['lead', 'persistent-decoy', 'delayed', 'missing', 'single', 'conflict', 'recovery'].includes(family)) {
          z += .38 + amplitude * (t - onset) / (length - 1 - onset);
          if (family === 'delayed' && fromEnd > 2) z -= .21;
          if (family === 'recovery' && fromEnd < 3) z -= .42;
        }
      }
      if (j === decoy && (family === 'persistent-decoy' ? t >= 2 : fromEnd <= 4) &&
        ['lead', 'persistent-decoy', 'delayed', 'missing', 'conflict'].includes(family)) {
        z += .36 + nuisance - (family === 'conflict' ? -.035 : .026) * (4 - Math.min(4, fromEnd));
      }
      if (family === 'spike' && j === cause && fromEnd === 0) z += .58;
      if (family === 'late-crossover') {
        if (j === cause && fromEnd < 4) z += .23 + amplitude * (4 - fromEnd);
        if (j === decoy && t >= 2) z += .42 + nuisance - .025 * Math.max(0, t - 5);
      }
      if (family === 'oscillating-decoy' || family === 'dropout-burst') {
        if (j === cause && t >= onset) z += .46 + amplitude - .017 * (t - onset);
        if (j === decoy) z += .4 + nuisance * Math.sin(phase + t * 1.35);
      }
      if (family === 'unresolved-handoff') {
        if (j === cause && t >= 3) z += fromEnd > 2 ? .57 : .39;
        if (j === decoy && fromEnd <= 4) z += .47 + amplitude;
      }
      if (family === 'raised-background') z += .28 + .07 * Math.sin(t * .7 + j);
      const masked = family === 'missing' && j === maskLane && (t === maskStart || (missingLast && fromEnd === 0)) ||
        family === 'dropout-burst' && j === maskLane && t >= maskStart && t < maskStart + 3;
      return masked || rng() < .015 ? null : Math.round(Math.max(0, Math.min(j === 0 ? 1500 : 100, cut * (1 + z))) * 100) / 100;
    }) as [number | null, number | null, number | null]);
    return { id: `${split}:${family}:${i}`, family, target, samples };
  }));
}
