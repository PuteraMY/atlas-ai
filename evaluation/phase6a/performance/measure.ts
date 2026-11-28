// Disposable loopback HTTP rehearsal. Only the fixed public error-surge fixture is accepted.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { generateTelemetry } from '../../../src/engine';
import { createAppServer } from '../../../server/http';
import { diagnosisV2MediaType } from '../../../server/diagnosis-v2';
import { assessCombinedHybrid } from '../hybrid/combined';

async function listen(server: Server) {
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  return (server.address() as AddressInfo).port;
}
async function close(server: Server) {
  const ended=once(server,'close');
  server.close(); server.closeAllConnections(); await ended;
}
async function startModel() {
  const [weights,tokenizer]=process.argv.slice(2);
  if (!weights || !tokenizer) throw Error('Pass the pinned ONNX model and tokenizer paths');
  const reservation=createServer(), port=await listen(reservation);
  await close(reservation);
  const file=fileURLToPath(new URL('../hybrid/model_server.py',import.meta.url));
  const child=spawn('python3',[file,'--weights',weights,'--tokenizer',tokenizer,'--port',String(port)],{stdio:'inherit'});
  const end=once(child,'exit');
  const stop=async()=>{ if(child.exitCode===null && child.signalCode===null) child.kill(); await end; };
  try {
    const until=performance.now()+15_000;
    while(performance.now()<until && child.exitCode===null){
      const reply=await fetch('http://127.0.0.1:'+port+'/health',{signal:AbortSignal.timeout(250)}).catch(()=>null);
      if(reply?.ok){ await reply.json(); process.env.ATLAS_PHASE6A_LLM_PORT=String(port); return stop; }
      await delay(30);
    }
    throw Error('Model failed to become ready');
  } catch (error) {await stop();throw error;}
}

// Keep structured server diagnostics on stderr so stdout is one JSON report.
console.info = console.error;
const samples=generateTelemetry('errors').map(r=>({...r,time:'2035-01-01T'+r.time+':00Z'}));
const elapsed:Record<string,number[]>={rules:[],cold:[],warm:[]};
const traces:unknown[]=[];
for(let session=0;session<5;session++){
  let stop:(()=>Promise<void>)|undefined;
  const server=createServer(async(req,res)=>{
    if(req.url!=='/fixed-errors' || req.method!=='POST'){res.writeHead(404).end();return;}
    try {
      stop??=await startModel();
      const outcome=await assessCombinedHybrid(samples);
      res.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify(outcome));
    } catch {res.writeHead(503).end();}
  });
  const port=await listen(server);
  try{
    for(let i=0;i<5;i++){
      const start=performance.now();
      const reply=await fetch('http://127.0.0.1:'+port+'/fixed-errors',{method:'POST',signal:AbortSignal.timeout(25000)});
      if(!reply.ok) throw Error('Incomplete combined HTTP rehearsal');
      const outcome=await reply.json();
      elapsed[i===0?'cold':'warm'].push(performance.now()-start);
      traces.push(outcome);
    }
  }finally{await close(server);await stop?.();}
}
const {server}=createAppServer(new Map());
const port=await listen(server);
try {
  for(let i=0;i<20;i++){
    const start=performance.now();
    const r=await fetch('http://127.0.0.1:'+port+'/api/diagnose',{method:'POST',
      headers:{'Content-Type':'application/json',Accept:diagnosisV2MediaType},body:'{"scenario":"errors"}'});
    if(r.status!==200 || (await r.json()).status.inference!=='disabled')throw Error('Unexpected production response');
    elapsed.rules.push(performance.now()-start);
  }
}finally{await close(server);}
const timing=Object.fromEntries(Object.entries(elapsed).map(([arm,ms])=>{
  const sorted=[...ms].sort((a,b)=>a-b);
  return [arm,{n:ms.length,p50:sorted[Math.ceil(.5*ms.length)-1],p95:sorted[Math.ceil(.95*ms.length)-1],ms}];
}));
console.log(JSON.stringify({node:process.version,coldBoundary:'model process startup plus HTTP assessment',timing,traces},null,2));
