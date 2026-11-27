import {fixtures,labels} from '../../phase2c-fixtures';
import {assessHybrid,assessLanguageHybrid,type Sample} from './inference';
import {metrics,type Metric} from './evidence';

const rows=[];
for(const f of fixtures) {
  const input:Sample[]=f.samples.map((r,i)=>({...r,time:new Date(Date.UTC(2020,0,1,0,5*i)).toISOString()}));
  const target=metrics.includes(labels[f.id] as Metric)?labels[f.id]:null;
  const ranker=assessHybrid(input),language=await assessLanguageHybrid(input);
  rows.push({id:f.id,target,ranker,language});
}
const ratio=(n:number,d:number)=>({hits:n,of:d,rate:d?n/d:null});
const p95=(times:number[])=>times.sort((a,b)=>a-b)[Math.ceil(times.length*.95)-1]??null;
const attempts=rows.filter(r=>r.language.llmAttempted);
const accepted=rows.filter(r=>r.language.llmAccepted);
const onTarget=rows.filter(r=>r.target!==null);
console.log(JSON.stringify({study:'published development pilot, ranker training overlap',cases:rows.length,
  positiveGold:onTarget.length,attempts:attempts.length,accepted:accepted.length,
  acceptedRelevance:ratio(accepted.filter(r=>r.language.investigation===r.target).length,accepted.length),
  acceptedCoverage:ratio(accepted.filter(r=>r.target!==null).length,onTarget.length),
  falseConcrete:rows.filter(r=>r.language.investigation!==null && r.language.investigation!==r.target).length,
  deliveredCorrect:ratio(rows.filter(r=>r.language.investigation===r.target).length,rows.length),
  rankerCorrect:ratio(rows.filter(r=>r.ranker.investigation===r.target).length,rows.length),
  attemptP95Ms:p95(attempts.map(r=>r.language.llmMs!)),rows},null,2));
