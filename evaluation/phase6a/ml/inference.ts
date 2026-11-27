import weights from './weights.json';
import { baseline, features, horizons, limits, metrics, reference, usable, valid, type Frame } from './features';

export type Arm = 'ml' | 'dl' | 'fusion' | 'rules' | 'chronology';
type Head = 'ml' | 'dl';
function logits(input: number[], head: Head) {
  const model = weights.models[head];
  let activation = input;
  model.weights.forEach((layer, index) => {
    const out = [...model.biases[index]];
    activation.forEach((v, i) => {
      for (let j = 0; j < out.length; j++) out[j] += v * layer[i][j];
    });
    activation = index === model.weights.length - 1 ? out : out.map(v => Math.max(0, v));
  });
  return activation;
}
function scores(rows: readonly Frame[], arm: Arm) {
  if (arm === 'rules' || arm === 'chronology') return baseline(rows, arm);
  const x = features(rows).map((v,i) => Math.max(-8, Math.min(8, (v-weights.mean[i])/weights.scale[i])));
  const first = logits(x, arm === 'dl' ? 'dl' : 'ml');
  const second = arm === 'fusion' ? logits(x, 'dl') : null;
  return first.map((raw, i) => {
    const {slope,intercept} = weights.calibration[arm][i];
    const logit = (second ? (raw+second[i])/2 : raw)*slope+intercept;
    return 1/(1+Math.exp(-Math.max(-50,Math.min(50,logit))));
  });
}
function byHorizon<T>(values: T[]) {
  return {1: values[0], 3: values[1], 6: values[2]};
}

export function predict(prefix: readonly Frame[], arm: Arm = 'fusion') {
  const rows = prefix.slice(-24);
  const observed = usable(rows) && rows.every((row,i) => {
    const at = Date.parse(row.time);
    return Number.isFinite(at) && (i === 0 || at - Date.parse(rows[i-1].time) === 300000);
  });
  if (!observed) return {
    probability: null, decision: 'abstain' as const, risks: byHorizon<number|null>([null,null,null]),
    warnings: byHorizon([false,false,false]), explanation: null,
  };
  const factual = scores(rows, arm);
  const thresholds = arm === 'rules' || arm === 'chronology' ? [0.5,0.5,0.5,0.5] :
    weights.calibration[arm].map(c=>c.threshold);
  const below = metrics.slice(0,3).every((m,i)=>valid(rows.at(-1)![m]) && rows.at(-1)![m]! < limits[i]);
  // Intervene on one input stream at a time and rerun the identical scoring path.
  const effects = metrics.map(metric => {
    const replacement = reference(rows,metric);
    const counterfactual = scores(rows.map(r => r[metric] === null ? r : {...r,[metric]:replacement}),arm)[0];
    return { metric, replacement, counterfactual, delta: factual[0]-counterfactual };
  });
  const top = effects.reduce((a,b)=>Math.abs(a.delta)>=Math.abs(b.delta)?a:b);
  return {
    probability: factual[0], decision: factual[0]>=thresholds[0] ? 'alert' as const : 'clear' as const,
    risks: byHorizon(horizons.map((_,i)=>below ? factual[i+1] : null)),
    warnings: byHorizon(horizons.map((_,i)=>below && factual[i+1]>=thresholds[i+1])),
    explanation: { method: 'single-stream-replacement' as const, factual: factual[0], threshold: thresholds[0],
      metric: top.metric, counterfactual: top.counterfactual, delta: top.delta, effects },
  };
}
