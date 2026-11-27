import { describe, expect, it } from 'vitest';
import { assessHybrid, assessLanguageHybrid, safeFallback, type Sample } from './inference';

const prefix=(a:number[],b:number[],c:number[]):Sample[]=>a.map((value,i)=>({
  time:new Date(Date.UTC(2026,0,1,0,5*i)).toISOString(),latency:value,errors:b[i],cpu:c[i],requests:1000
}));
const example=prefix([200,220,460,480,505],[1,2,3,5.2,5.5],[40,42,45,46,45]);
describe('verified ranking',()=>{
  it('returns original timestamped observations, including terminal equality',()=>{
    const x=prefix([200,210,440,450,450],[0,0,0,0,0],[45,45,45,45,45]);
    expect(assessHybrid(x)).toMatchObject({investigation:'latency',source:'verified-ranker',
      citations:[{bin:3,metric:'latency',value:450},{bin:4,metric:'latency',value:450}]});
  });
  it('compares competing persistence and refuses a tie, an isolated excursion or degraded readings',()=>{
    expect(assessHybrid(example).investigation).toBe('latency');
    expect(assessHybrid(prefix([100,500,500],[1,8,8],[20,20,20])).investigation).toBeNull();
    expect(assessHybrid(prefix([100,100,500],[1,1,1],[20,20,20])).investigation).toBeNull();
    expect(assessHybrid(example.map((r,i)=>i===4?{...r,cpu:null}:r)).investigation).toBeNull();
    expect(assessHybrid(example.map((r,i)=>i===3?{...r,time:example[0].time}:r)).investigation).toBeNull();
  });
  it('keeps an invalid ranker from overriding observed evidence and exactly recovers on a thrown ranker',()=>{
    const selectSecondary=()=>[{metric:'errors' as const,score:1}];
    expect(assessHybrid(example,{ranker:selectSecondary}).investigation).toBeNull();
    const fail=()=>{throw Error('provider failed');};
    expect(assessHybrid(example,{ranker:fail})).toEqual(safeFallback(example));
  });
  it('distinguishes local-model failure, model abstention and accepted model output',async()=>{
    const result=await assessLanguageHybrid(example,{port:0});
    expect(result).toMatchObject({...safeFallback(example),llmAttempted:false,llmAccepted:false,llmRaw:null,llmStatus:'unavailable'});
    expect((await assessLanguageHybrid([])).llmStatus).toBe('no-call');
  });
});
