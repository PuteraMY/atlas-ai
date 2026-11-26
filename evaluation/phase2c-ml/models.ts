import { random } from './corpus';

export type Row = { x: number[]; active: boolean; clean: boolean };
export type Score = (x: number[]) => number;
export const training = { lrSteps: 350, aeEpochs: 28, aeSeed: 12647, aeWidths: [12, 8, 3, 8, 12] } as const;

export function fit(rows: Row[]): { zMax: Score; changeAware: Score; lr: Score; ae: Score } {
  // Shared coordinate scaling, fitted exclusively on stable training normals.
  const normal = rows.filter(r => r.clean).map(r => r.x);
  const average = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;
  const mean = normal[0].map((_, j) => average(normal.map(x => x[j])));
  const sd = mean.map((m, j) => Math.max(1e-8, Math.sqrt(average(normal.map(x => (x[j] - m) ** 2)))));
  const scale = (x: number[]) => x.map((v, j) => (v - mean[j]) / sd[j]);
  const changes = (x: number[]) => x.slice(0, 4).map((v, j) => (v - (x[j + 4] + x[j + 8]) / 2) * (j === 3 ? -1 : 1));
  const normalChanges = normal.map(changes);
  const changeMean = changes(normal[0]).map((_, j) => average(normalChanges.map(x => x[j])));
  const changeSd = changeMean.map((m, j) => Math.max(1e-8, Math.sqrt(average(normalChanges.map(x => (x[j] - m) ** 2)))));
  const zMax: Score = x => Math.max(...scale(x).map((z, j) => j % 4 === 3 ? -z : z));
  const inputs = rows.map(r => scale(r.x));
  const weights = mean.map(() => 0);
  let bias = 0;
  const sigmoid = (s: number) => 1 / (1 + Math.exp(-s));
  const lr = (x: number[]) => sigmoid(x.reduce((sum, v, j) => sum + v * weights[j], bias));
  for (let step = 0; step < training.lrSteps; step++) {
    const gradient = weights.map(() => 0);
    let intercept = 0;
    inputs.forEach((x, i) => {
      const delta = lr(x) - Number(rows[i].active);
      intercept += delta;
      x.forEach((v, j) => { gradient[j] += delta * v; });
    });
    weights.forEach((w, j) => { weights[j] -= 0.06 * (gradient[j] / rows.length + 0.01 * w); });
    bias -= 0.06 * intercept / rows.length;
  }

  // Symmetric 4-layer bottleneck AE, tanh hidden layers and linear output, trained with SGD on MSE.
  const rng = random(training.aeSeed);
  const widths = training.aeWidths;
  const layers = widths.slice(1).map((width, l) => ({
    w: Array.from({ length: width }, () => Array.from({ length: widths[l] }, () => (2 * rng() - 1) * Math.sqrt(6 / (width + widths[l])))),
    b: Array<number>(width).fill(0),
  }));
  const forward = (x: number[]) => {
    const values = [x];
    layers.forEach(({ w, b }, l) => values.push(w.map((neuron, j) => {
      const z = neuron.reduce((sum, v, k) => sum + v * values[l][k], b[j]);
      return l === layers.length - 1 ? z : Math.tanh(z);
    })));
    return values;
  };
  const clean = normal.map(scale);
  const order = clean.map((_, i) => i);
  for (let epoch = 0; epoch < training.aeEpochs; epoch++) {
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    for (const i of order) {
      const x = clean[i];
      const a = forward(x);
      let delta = a[layers.length].map((v, j) => 2 * (v - x[j]) / x.length);
      for (let l = layers.length - 1; l >= 0; l--) {
        const { w, b } = layers[l];
        const prev = l > 0 ? a[l].map((v, j) => (1 - v * v) * w.reduce((sum, row, k) => sum + row[j] * delta[k], 0)) : [];
        w.forEach((row, j) => {
          b[j] -= 0.01 * delta[j];
          row.forEach((v, k) => { row[k] = v - 0.01 * delta[j] * a[l][k]; });
        });
        delta = prev;
      }
    }
  }
  return {
    zMax,
    changeAware: x => Math.max(zMax(x), ...changes(x).map((v, j) => (v - changeMean[j]) / changeSd[j])),
    lr: x => lr(scale(x)),
    ae: x => { const z = scale(x); return average(forward(z)[layers.length].map((v, j) => (v - z[j]) ** 2)); },
  };
}
