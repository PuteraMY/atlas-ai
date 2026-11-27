import { expect, it } from 'vitest';
import { predict, type Arm } from './inference';
import { type Frame } from './features';
const rows: Frame[] = Array.from({length:24},(_,i)=>({time:new Date(Date.UTC(2034,0,1,0,5*i)).toISOString(),
  latency:100+Math.max(0,i-16)*65,errors:.5,cpu:44,requests:680}));
it.each<Arm>(['ml','dl','fusion','rules','chronology'])('%s cites a reproducible intervention and refuses broken timing',arm=>{
  const result = predict(rows,arm);
  expect(result.decision).not.toBe('abstain');
  const evidence = result.explanation!;
  for(const effect of evidence.effects) {
    const alternative = rows.map(row=>({...row,[effect.metric]:effect.replacement}));
    expect(predict(alternative,arm).probability).toBeCloseTo(effect.counterfactual,12);
    expect(effect.delta).toBeCloseTo(result.probability!-effect.counterfactual,12);
  }
  expect(predict([...rows,rows.at(-1)!],arm).decision).toBe('abstain');
  expect(predict([...rows.slice(0,-1),{...rows.at(-1)!,errors:null}],arm).probability).toBeNull();
  expect(result.risks[3]).toBeNull();
});
