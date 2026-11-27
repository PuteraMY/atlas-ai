import { cuts, random } from './phase4d5-corpus';
import { lanes, type Samples } from './temporal-selector';

export type Score = (x: number[]) => number;
export type Row = { x: number[]; y: number };
const dot = (a: number[], b: number[]) => a.reduce((sum, x, j) => sum + x * b[j], 0);
export const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));

export function features(samples: Samples) {
  const summaries = lanes.map(lane => {
    const z = samples.map(row => row[lane] === null ? null : Math.max(-1, Math.min(2, row[lane]! / cuts[lane] - 1)));
    const avg = (part: typeof z) => {
      const values = part.filter(v => v !== null);
      return values.length ? values.reduce((a, b) => a + b, 0) / values.length : -.5;
    };
    const end = z.at(-1) ?? -.5;
    const recent = avg(z.slice(-3));
    const prior = avg(z.slice(-6, -3));
    const early = avg(z.slice(0, 4));
    const breaches = z.flatMap((v, i) => v !== null && v > 0 ? [i] : []);
    return [end, recent, prior, early, recent - prior, recent - early, end - avg(z.slice(-4, -1)),
      breaches.length / z.length, (breaches[0] ?? z.length) / z.length,
      z.filter(v => v === null).length / z.length, Number(z.at(-1) === null)];
  });
  return lanes.map(lane => [...summaries[lane], ...summaries[lane].map((value, j) =>
    value - Math.max(...lanes.filter(other => other !== lane).map(other => summaries[other][j])))]);
}

export const modelSpec = { epochs: 90, batch: 64, rate: .08, l2: .001, hidden: 12, seed: 45151, trees: 120, shrinkage: .18, bins: 16 };

// Same seeded minibatches and scaling for logistic regression and one-hidden-layer MLP.
export function fitLinearOrNeural(rows: Row[], hidden: number): Score {
  const { epochs, batch, rate, l2, seed } = modelSpec;
  const rng = random(seed);
  const width = rows[0].x.length;
  const mean = rows[0].x.map((_, j) => rows.reduce((s, r) => s + r.x[j], 0) / rows.length);
  const sd = mean.map((m, j) => Math.max(.03, Math.sqrt(rows.reduce((s, r) => s + (r.x[j] - m) ** 2, 0) / rows.length)));
  const scale = (x: number[]) => [...x.map((v, j) => Math.max(-8, Math.min(8, (v - mean[j]) / sd[j]))), 1];
  const inputs = rows.map(r => scale(r.x));
  const init = (n: number) => Array.from({ length: n }, () => hidden ? (rng() * 2 - 1) / Math.sqrt(n) : 0);
  const w = Array.from({ length: hidden }, () => init(width + 1));
  const out = init(hidden ? hidden + 1 : width + 1);
  const encode = (x: number[]) => hidden ? [...w.map(unit => Math.tanh(dot(unit, x))), 1] : x;
  const order = rows.map((_, i) => i);
  for (let epoch = 0; epoch < epochs; epoch++) {
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    for (let start = 0; start < order.length; start += batch) {
      const dw = w.map(unit => unit.map(() => 0));
      const dout = out.map(() => 0);
      const stop = Math.min(start + batch, order.length);
      for (let k = start; k < stop; k++) {
        const i = order[k];
        const x = inputs[i];
        const a = encode(x);
        const d = sigmoid(dot(out, a)) - rows[i].y;
        a.forEach((v, j) => { dout[j] += d * v; });
        w.forEach((_, j) => {
          const error = d * out[j] * (1 - a[j] ** 2);
          x.forEach((v, l) => { dw[j][l] += error * v; });
        });
      }
      const update = (values: number[], grad: number[]) => values.forEach((v, j) => {
        values[j] -= rate * (grad[j] / (stop - start) + (j === values.length - 1 ? 0 : l2 * v));
      });
      update(out, dout);
      w.forEach((unit, j) => update(unit, dw[j]));
    }
  }
  return x => dot(out, encode(scale(x)));
}

// Logistic gradient boosting with depth-one trees, training-only quantile splits,
// and regularized Newton leaf updates. No model dependencies or external process.
export function fitBoostedArtifact(rows: Row[]) {
  const { trees, shrinkage, bins } = modelSpec;
  const thresholds = rows[0].x.map((_, j) => {
    const sorted = rows.map(r => r.x[j]).sort((a, b) => a - b);
    return [...new Set(Array.from({ length: bins - 1 }, (_, i) => sorted[Math.floor((i + 1) * sorted.length / bins)]))];
  });
  const bucket = thresholds.map((ts, j) => rows.map(r => {
    const idx = ts.findIndex(t => r.x[j] <= t);
    return idx < 0 ? ts.length : idx;
  }));
  const prior = rows.reduce((s, r) => s + r.y, 0) / rows.length;
  const bias = Math.log(prior / (1 - prior));
  const logits = rows.map(() => bias);
  const forest: { j: number; t: number; left: number; right: number }[] = [];
  for (let k = 0; k < trees; k++) {
    const p = logits.map(sigmoid);
    const g = p.map((v, i) => rows[i].y - v);
    const h = p.map(v => v * (1 - v));
    let best = -Infinity;
    let tree: typeof forest[number] | undefined;
    thresholds.forEach((ts, j) => {
      const gs = new Float64Array(ts.length + 1);
      const hs = new Float64Array(ts.length + 1);
      const ns = new Uint32Array(ts.length + 1);
      bucket[j].forEach((b, i) => { gs[b] += g[i]; hs[b] += h[i]; ns[b]++; });
      let gl = 0, hl = 0, nl = 0;
      let gr = gs.reduce((a, b) => a + b, 0), hr = hs.reduce((a, b) => a + b, 0);
      ts.forEach((t, b) => {
        gl += gs[b]; gr -= gs[b]; hl += hs[b]; hr -= hs[b]; nl += ns[b];
        if (nl < 25 || rows.length - nl < 25) return;
        const gain = gl ** 2 / (hl + 2) + gr ** 2 / (hr + 2);
        if (gain > best) {
          best = gain;
          tree = { j, t, left: shrinkage * gl / (hl + 2), right: shrinkage * gr / (hr + 2) };
        }
      });
    });
    if (!tree) break;
    const { j, t, left, right } = tree;
    forest.push(tree);
    rows.forEach((r, i) => { logits[i] += r.x[j] <= t ? left : right; });
  }
  return { bias, forest };
}

export function scoreBoosted({ bias, forest }: ReturnType<typeof fitBoostedArtifact>, x: number[]) {
  return forest.reduce((s, { j, t, left, right }) => s + (x[j] <= t ? left : right), bias);
}

export function fitBoosted(rows: Row[]): Score {
  const artifact = fitBoostedArtifact(rows);
  return x => scoreBoosted(artifact, x);
}
