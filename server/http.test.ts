import { afterEach, expect, it, vi } from 'vitest';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { createAppServer } from './http';
import { diagnosisHandler } from './diagnose';
import { diagnosisV2MediaType, type DiagnosisV2 } from './diagnosis-v2';
import { assessScenario, fallbackResponse, isDiagnosisResponse } from '../src/diagnosis-contract';
import type { SelectCheck } from './assessment';

const close: (() => Promise<void>)[] = [];
afterEach(async () => { await Promise.all(close.splice(0).map(f=>f())); vi.unstubAllEnvs(); });
async function start(token?: string, select?: SelectCheck) {
  const {server} = createAppServer(new Map(), token, diagnosisHandler(select));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  close.push(async()=>{const closed = once(server,'close'); server.close(); server.closeAllConnections(); await closed;});
  return 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
}
const golden = assessScenario({scenario:'errors'});
function post(url:string, headers:Record<string,string>={}) {
  return fetch(url+'/api/diagnose',{method:'POST',headers:{'Content-Type':'application/json',...headers},body:'{"scenario":"errors"}'});
}
it('requires authenticated ingress on probes and serves both representations of the same evidence',async()=>{
  const token=randomBytes(32).toString('hex'), url=await start(token);
  const auth={'X-Atlas-Ingress-Token':token,'X-Atlas-Principal':'judge'};
  expect((await fetch(url+'/api/readyz')).status).toBe(403);
  expect((await post(url,{'X-Atlas-Principal':'judge'})).status).toBe(403);
  expect((await fetch(url+'/api/readyz',{headers:auth})).status).toBe(200);
  expect(isDiagnosisResponse(await (await post(url,auth)).json(),golden)).toBe(true);
  const res=await post(url,{...auth,Accept:diagnosisV2MediaType});
  const value:DiagnosisV2=await res.json();
  expect(res.headers.get('vary')).toBe('Accept');
  expect(value.status).toEqual({source:'synthetic-replay',inference:'disabled',requiresApproval:true});
  expect(value.result).toEqual(golden.result);
  expect(value.prediction.status).toBe('unavailable');
  expect(value.explanation.observations.find(e=>e.metric==='errors')?.firstObservedBreach?.observedAt).toBe('09:40');
});
it('withholds further adapter work after timed-out calls and recovers all slots when it settles',async()=>{
  vi.stubEnv('ATLAS_OLLAMA_DEADLINE_MS','60');
  const finish: (()=>void)[]=[];
  const adapter=vi.fn<SelectCheck>(()=>new Promise(resolve=>finish.push(()=>resolve(null))));
  const url=await start(undefined,adapter);
  for(let i=0;i<4;i++) expect(await (await post(url)).json()).toEqual(fallbackResponse(golden,'timeout'));
  expect(await (await post(url)).json()).toEqual(fallbackResponse(golden,'provider-error'));
  expect(adapter).toHaveBeenCalledTimes(4);
  finish.splice(0).forEach(f=>f());
  adapter.mockResolvedValueOnce(null);
  expect(await (await post(url)).json()).toEqual(fallbackResponse(golden,'invalid-output'));
  expect(adapter).toHaveBeenCalledTimes(5);
});
it('bounds a principal burst and reopens the bucket after refill', async()=>{
  const url=await start();
  for(let i=0;i<32;i++){
    const res=await post(url); await res.arrayBuffer();
    if(res.status===429){
      expect(res.headers.get('retry-after')).toBe('1');
      await new Promise(resolve=>setTimeout(resolve,300));
      expect((await post(url)).status).toBe(200);
      return;
    }
    expect(res.status).toBe(200);
  }
  throw new Error('Expected admission control on this burst');
});
