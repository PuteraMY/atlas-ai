// Independently seeded research streams. This program only generates training and calibration episodes.
import { baseline, features, horizons, limits, metrics, usable, type Frame } from './features.ts';
const sizes = {train:560, calibration:240} as const;
const seeds = {train:602911, calibration:360281} as const;
const families = ['steady','quiet-spike','demand-step','demand-ramp','capacity-flap','latency','errors','cpu','collapse','mixed','benign-contraction','elastic-rebalance'];
function generate(split:keyof typeof sizes) {
  let state:number=seeds[split];
  const rand=()=>{state=(Math.imul(1664525,state)+1013904223)>>>0;return state/2**32};
  const noise=()=> (rand()+rand()+rand()-1.5);
  const records=[];
  for(let ep=0;ep<sizes[split];ep++){
    const family=families[ep%families.length], length=46;
    const onset=9+Math.floor(rand()*12), duration=3+Math.floor(rand()*13), end=onset+duration;
    const plateau=rand()<.45, ramp=rand()<.5 ? 1 : 3+Math.floor(rand()*5);
    const scale=.65+rand()*.95, tail=2+Math.floor(rand()*6), phase=rand()*6;
    const ambient=[100+rand()*180,.15+rand()*1.6,25+rand()*39,500+rand()*850];
    const jitter=.5+.9*rand(), period=1+Math.floor(rand()*3), severity=1+rand()*.7;
    const incident=['latency','errors','cpu','mixed','collapse','capacity-flap'].includes(family), active:boolean[]=[], recovery:boolean[]=[], trueValues:number[][]=[];
    const samples:Frame[]=[];
    for(let t=0;t<length;t++){
      const load=Math.sin(t/(4+ep%4)+phase)*.7 + noise()*.4;
      const x=[ambient[0]+load*30+noise()*25*jitter,ambient[1]+noise()*.65*jitter,
        ambient[2]+load*7+noise()*7*jitter,ambient[3]+load*90+noise()*65*jitter];
      active.push(incident && t>=onset && t<end);
      recovery.push(incident && t>=end && t<end+tail);
      const progress= t<onset || t>=end+tail ? 0 : t>=end ? .62*(1-(t-end+1)/(tail+1)) :
        Math.min(1,.42+(t-onset+.2)/ramp);
      const v=progress*scale;
      if(family==='quiet-spike' && t===onset){ x[0]+=300*scale; x[2]+=20; }
      if(family.startsWith('demand-') && t>=onset && (plateau || t<end)){
        const loadup=scale*(family==='demand-step'?1:Math.min(1,(t-onset+1)/7));
        x[3]+=470*loadup; x[0]+=110*loadup; x[2]+=24*loadup; x[1]+=.25*loadup;
      }
      if(family==='benign-contraction' && t>=onset && t<end){
        const fraction=.55*Math.min(1,(t-onset+1)/3);
        x[3]*=1-fraction; x[2]*=1-.45*fraction; x[0]*=1-.25*fraction;
      }
      if(family==='elastic-rebalance' && t>=onset && t<end){
        x[2]+=25*v; x[3]+=340*v; x[0]+=28*v;
      }
      if(family==='latency'){x[0]+=320*v; x[3]-=60*v;}
      if(family==='errors'){x[1]+=6.1*v; x[3]-=150*v;}
      if(family==='cpu'){x[2]+=44*v; x[0]+=145*v;}
      if(family==='mixed'){x[2]+=25*v; x[1]+=3.9*v; x[0]+=190*v; x[3]-=115*v;}
      if(family==='collapse'){x[3]-=Math.min(ambient[3]*.83,590)*v; x[1]+=.8*v;}
      if(family==='capacity-flap'){
        const pulse=Math.floor(Math.max(0,t-onset)/period)%2;
        x[0]+=(pulse?90:260)*v; x[2]+=(pulse?20:40)*v; x[1]+=(pulse?3.7:.9)*v;
        x[3]-=(pulse?260:100)*v*severity;
      }
      const capped=x.map((n,i)=>Math.max(0,i===2?Math.min(100,n):n));
      trueValues.push(capped);
      const observed=capped.map(n=>rand()<.012?null:n);
      const time=new Date(Date.UTC(2041,1,1)+t*300000).toISOString();
      samples.push({time, latency:observed[0], errors:observed[1],cpu:observed[2],requests:observed[3]});
    }
    for(let t=2;t<length-6;t++){
      const w=samples.slice(Math.max(0,t-23),t+1);
      const actual=(i:number)=>trueValues[i].slice(0,3).some((v,k)=>v>=limits[k]);
      const forecast=horizons.map(h=>Number(Array.from({length:h},(_,k)=>actual(t+k+1)).some(Boolean)));
      records.push({x:features(w), y:[Number(active[t]),...forecast], usable:usable(w),
        pre:metrics.slice(0,3).every((m,i)=>w.at(-1)![m]!==null && w.at(-1)![m]!<limits[i]),
        family,recovery:recovery[t],ep, rules:baseline(w,'rules'), chronology:baseline(w,'chronology')});
    }
  }
  return records;
}
const split=process.argv[2];
if(split!=='train' && split!=='calibration') throw Error('Expected train or calibration');
process.stdout.write(JSON.stringify(generate(split)));
