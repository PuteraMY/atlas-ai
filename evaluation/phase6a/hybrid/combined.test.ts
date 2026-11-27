import { expect, it } from 'vitest';
import { combineHybridResults } from './combined';
import { assessHybrid, safeFallback, type LanguageDecision } from './inference';

it('requires each component and verified bytes, and separates exact fallback from model acceptance',()=>{
  const prefix=[120,150,200,510,515,519].map((latency,i)=>({latency,errors:.5,cpu:45,requests:1000,time:new Date(i*300000).toISOString()}));
  const ranked=assessHybrid(prefix);
  const language:LanguageDecision={...ranked,source:'verified-llm',llmRaw:'latency',llmAttempted:true,
    llmAccepted:true,llmStatus:'accepted',llmMs:45,modelMs:40,allowed:['latency']};
  const alert={decision:'alert' as const,probability:.91};
  expect(combineHybridResults(prefix,alert,ranked,language).source).toBe('combined-verified');
  expect(combineHybridResults(prefix,{...alert,decision:'clear'},ranked,language).investigation).toBeNull();
  expect(combineHybridResults(prefix,alert,ranked,{...language,llmRaw:'cpu'}).investigation).toBeNull();
  expect(combineHybridResults(prefix,alert,ranked,{...language,citations:[]}).investigation).toBeNull();
  expect(combineHybridResults(prefix,alert,ranked,{...language,llmStatus:'timeout',llmAccepted:false}))
    .toMatchObject({...safeFallback(prefix),llmAccepted:false});
});
