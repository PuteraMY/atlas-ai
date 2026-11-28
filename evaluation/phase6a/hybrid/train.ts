// Fit shared lane weights only on the published Phase 2C development fixtures.
// Normalize legacy display times to the five-minute scoring wire; values and labels stay unchanged.
import { fixtures, labels } from '../../phase2c-fixtures';
import { inspect, metrics } from './evidence';

const training = fixtures.flatMap(({id,samples}) => {
  const rows = samples.map((r,i)=>({...r,time:new Date(Date.UTC(2020,0,1,0,5*i)).toISOString()}));
  return inspect(rows).lanes.map(l=>({x:[1,...l.features], y:Number(labels[id]===l.metric)}));
});
const w = Array(5).fill(0) as number[];
for(let it=0;it<1600;it++){
  const g=w.map((v,i)=>i ? 0.008*v : 0);
  for(const {x,y} of training){
    const p=1/(1+Math.exp(-w.reduce((sum,v,i)=>sum+v*x[i],0)));
    x.forEach((v,i)=>g[i]+=(p-y)*v/training.length);
  }
  g.forEach((d,i)=>w[i]-=0.18*d);
}
console.log(JSON.stringify({source:'published-phase2c-development',metrics,examples:training.length,weights:w},null,2));
