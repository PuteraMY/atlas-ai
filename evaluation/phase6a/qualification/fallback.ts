// Supplementary replay on canonical instants. A supported read-only fallback may be concrete.
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { assessHybrid, safeFallback, type Sample } from '../hybrid/inference';
import { canonicalInstant } from '../hybrid/transport';
const load=(file:string)=>JSON.parse(readFileSync(new URL(file,import.meta.url),'utf8'));
const episodes:{id:string;samples:Sample[]}[]=load('inputs.json');
const labels=new Map<string,string|null>(load('labels.json').map((l:{id:string;primary:string|null})=>[l.id,l.primary]));
const counts={invoked:0,exact:0,withheld:0,concrete:0,relevant:0,grounded:0};
for(const {id,samples} of episodes){
  const rows=samples.slice(0,18).map(r=>{
    const time=canonicalInstant(r.time);
    if(!time) throw Error('Expected a zoned instant');
    return {...r,time};
  });
  let invoked=false;
  const decision=assessHybrid(rows,{ranker:()=>{invoked=true;throw Error('Injected fault');}});
  if(!invoked)continue;
  counts.invoked++;
  if(isDeepStrictEqual(safeFallback(rows),decision)) counts.exact++;
  if(decision.investigation===null){counts.withheld++;continue;}
  counts.concrete++;
  if(decision.investigation===labels.get(id)) counts.relevant++;
  const {citations,investigation}=decision;
  if(new Set(citations.map(c=>c.bin)).size>=2 && citations.some(c=>c.bin===17) &&
    citations.every(c=>c.metric===investigation && rows[c.bin]?.[c.metric]===c.value &&
      c.value>=({latency:450,errors:5,cpu:85})[c.metric])) counts.grounded++;
}
console.log(JSON.stringify(counts,null,2));
