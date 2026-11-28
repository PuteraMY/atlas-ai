import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { once } from 'node:events';
import { it, expect } from 'vitest';
import { generateTelemetry } from '../../../src/engine';
import { assessCombinedHybrid } from './combined';
import { safeFallback } from './inference';

const prefix=generateTelemetry('errors').map(row=>({...row,time:'2035-01-01T'+row.time+':00Z'}));
it.each(['timeout','disconnect','bad-choice','bad-json'])('recovers the exact fallback through the combined path on %s',async fault=>{
  const server=createServer((_req,res)=>{
    if(fault==='timeout') return;
    if(fault==='disconnect') {res.destroy();return;}
    const bytes=fault==='bad-choice'?JSON.stringify({choice:'other',modelMs:0}):'{';
    res.writeHead(200,{'content-type':'application/json','content-length':Buffer.byteLength(bytes)}).end(bytes);
  });
  server.listen(0,'127.0.0.1'); await once(server,'listening');
  try {
    const result=await assessCombinedHybrid(prefix,{port:(server.address() as AddressInfo).port,timeoutMs:fault==='timeout'?30:1500});
    expect(result).toMatchObject({...safeFallback(prefix),llmAttempted:true,llmAccepted:false,
      llmStatus:({'bad-json':'provider-error','timeout':'timeout','disconnect':'provider-error','bad-choice':'invalid-response'})[fault]});
  } finally {
    const closed=once(server,'close'); server.close(); server.closeAllConnections(); await closed;
  }
});
