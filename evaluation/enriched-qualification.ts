import { createHash } from 'node:crypto';
import { features, freezeEnrichedDetector, persistence, type Frame } from './enriched-benchmark';
import type { EnrichedSample } from './enriched-policy';
import { scoreBoosted } from './phase4d5-models';

// Protocol v1. Labels describe injected impairment, not a threshold on observations.
// New simulator, same author/team context: this is not external validation.
const families = ['demand-cycle', 'retry-burst', 'gradual-throttle', 'capacity-flap', 'queue-drain'] as const;
const metrics = ['offered', 'accepted', 'completed', 'failed', 'timeouts', 'depth', 'saturation'] as const;
const sha256 = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

export function qualificationEpisode(family: typeof families[number], replicate: number) {
  // Independent PRNG and seed block. Reuse workload draws across families for pairing.
  let state = 581_027 + 8191 * replicate;
  const rng = () => ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  const start = 9 + Math.floor(rng() * 7);
  const stop = start + 6 + Math.floor(rng() * 8);
  const base = 280 + 900 * rng();
  const gain = .18 + .33 * rng();
  const dropoutStart = start - 2 + Math.floor(8 * rng());
  let queue = 0;
  const labels: { active: boolean; recovery: boolean }[] = [];
  const frames: Frame[] = Array.from({ length: 42 }, (_, t) => {
    const window = t >= start && t < stop;
    const active = window && family !== 'demand-cycle' && family !== 'queue-drain';
    labels.push({ active, recovery: t >= stop && t < stop + 6 && family !== 'demand-cycle' });
    const demand = base * (1 + .22 * Math.sin((t + replicate) / 4) + .18 * (rng() - .5)) * (family === 'demand-cycle' && window ? .63 : 1);
    const severity = !active ? 0 : gain * (family === 'capacity-flap' ? (t % 3 === 0 ? .24 : 1) :
      family === 'gradual-throttle' ? Math.min(1, .22 + (t - start) / 8) : 1);
    const accepted = demand * (1 - severity * (family === 'gradual-throttle' ? .7 : .15));
    const failed = accepted * severity * (family === 'retry-burst' ? .42 : .06);
    const timeouts = accepted * severity * .11;
    if (family === 'queue-drain' && t === start) queue = base * .85;
    const completed = Math.max(0, accepted * (1 - severity) + (active ? 0 : Math.min(queue, demand * .15)));
    queue = Math.min(2 * base, Math.max(0, queue + accepted - failed - timeouts - completed));
    const values = [demand, accepted, completed, failed, timeouts, queue, Math.min(1, queue / (2 * base))];
    const sample = Object.fromEntries(metrics.map((key, i) => {
      const missed = rng() < .09 || (t >= dropoutStart && t < dropoutStart + 3 && (i === 0 || i === 2));
      const delay = rng() < .22 ? 1 + Math.floor(rng() * 4) : 0;
      const noisy = Math.max(0, values[i] * (1 + .16 * (rng() - rng())) + (i === 6 ? .025 : 2) * (rng() - .5));
      return [key, missed ? { value: null, availableAt: null, sampledAt: null, source: 'missing' } : {
        value: i === 6 ? Math.min(1, noisy) : Math.round(noisy), sampledAt: t, availableAt: t + delay, source: 'simulated',
      }];
    })) as EnrichedSample;
    return { sample, requests: Math.round(completed) };
  });
  return { family, frames, labels };
}

export function qualifyEnrichedDetector() {
  const frozen = freezeEnrichedDetector();
  const modelDigest = sha256(frozen);
  if (modelDigest !== expectedModelDigest) throw new Error(`Frozen detector digest mismatch: ${modelDigest}`);
  const suite = families.flatMap(family => Array.from({ length: 48 }, (_, i) => qualificationEpisode(family, i)));
  const rules = persistence(true);
  const rows = suite.flatMap(e => e.frames.slice(6).map((_, i) => {
    const t = i + 6;
    const x = features(e.frames, t, true);
    return { ...e.labels[t], family: e.family, boosted: scoreBoosted(frozen.model, x) > frozen.threshold,
      persistence: rules(x) > frozen.controlThreshold };
  }));
  const count = (part: typeof rows, arm: 'boosted' | 'persistence') => {
    const tp = part.filter(r => r.active && r[arm]).length;
    const fn = part.filter(r => r.active && !r[arm]).length;
    const fp = part.filter(r => !r.active && r[arm]).length;
    const tn = part.filter(r => !r.active && !r[arm]).length;
    return { tp, fn, fp, tn, recall: tp + fn ? tp / (tp + fn) : null, falseAlertRate: fp + tn ? fp / (fp + tn) : null,
      recoveryAlerts: part.filter(r => r.recovery && r[arm]).length, recoveryFrames: part.filter(r => r.recovery).length };
  };
  const boosted = count(rows, 'boosted');
  const control = count(rows, 'persistence');
  const recallGain = boosted.recall! - control.recall!;
  return { protocol: 'enriched-qualification-v1', modelDigest, suiteDigest: sha256(suite), episodes: suite.length,
    frames: rows.length, boosted, control, recallGain,
    paired: {
      activeBoostedOnly: rows.filter(r => r.active && r.boosted && !r.persistence).length,
      activeControlOnly: rows.filter(r => r.active && r.persistence && !r.boosted).length,
    },
    passesNumericalGates: boosted.recall! >= .90 && boosted.falseAlertRate! <= .016 && recallGain > 0,
    byFamily: Object.fromEntries(families.map(f => {
      const part = rows.filter(r => r.family === f);
      return [f, { boosted: count(part, 'boosted'), control: count(part, 'persistence') }];
    })),
  };
}

const expectedModelDigest = '01914e59c2762f07e5cd38c2921dcf2b6fc91e18e5bf90fbeab81a7e1e688ebb';
if (process.argv[1]?.endsWith('enriched-qualification.ts')) {
  const report = qualifyEnrichedDetector();
  console.log(JSON.stringify(report, null, 2));
  if (!report.passesNumericalGates) process.exitCode = 1;
}
