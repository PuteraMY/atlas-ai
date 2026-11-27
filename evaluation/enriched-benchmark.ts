import { fitBoosted, fitBoostedArtifact, fitLinearOrNeural, sigmoid, type Score } from './phase4d5-models';
import { random } from './phase4d5-corpus';
import { assessEnrichedPolicy, type EnrichedSample } from './enriched-policy';

const metrics = ['offered', 'accepted', 'completed', 'failed', 'timeouts', 'depth', 'saturation'] as const;
const families = ['contraction', 'collapse', 'partial', 'saturation', 'spike', 'conflict', 'intermittent'] as const;
type Family = typeof families[number];
export type Frame = { requests: number; sample: EnrichedSample };
const mean = (x: number[]) => x.reduce((a,b) => a+b, 0) / x.length;

// Shared legacy trajectory within each replicate; instrument streams have separate noise and arrival delays.
export function episode(seed: number, family: Family) {
  const rng = random(seed);
  const sensor = random(seed + 4201);
  const onset = 7 + Math.floor(rng()*4), end = onset + 4 + Math.floor(rng()*4);
  const base = 450 + rng()*450, loss = .13 + rng()*.44;
  let queued = 0;
  const frames: Frame[] = Array.from({ length: 24 }, (_, t) => {
    const active = t >= onset && t < end;
    const ambient = base * (.92 + .16*rng());
    const requests = Math.round(ambient * (active ? 1-loss : 1));
    const pressure = active && (family === 'collapse' || family === 'partial' || family === 'saturation' || (family === 'intermittent' && (t-onset)%3 !== 2));
    const demand = pressure || (family === 'spike' && t === onset) ? ambient * (family === 'saturation' ? 1.25 : 1) : requests;
    const accepted = pressure ? demand * (family === 'collapse' ? .76 : .96) : demand;
    const capacity = pressure ? requests : Math.min(accepted + queued, accepted * 1.18);
    const failed = Math.max(0, accepted - capacity) * (family === 'partial' ? .42 : .08);
    const timeouts = Math.max(0, accepted - capacity) * .12;
    queued = Math.min(base, Math.max(0, queued + accepted - capacity - failed - timeouts));
    const values = [demand, accepted, capacity, failed, timeouts, queued, Math.min(1, queued / base)];
    const sample = Object.fromEntries(metrics.map((key, i) => {
      const missing = sensor() < (family === 'intermittent' ? .14 : .05);
      const delay = sensor() < .12 ? 1 + Math.floor(sensor()*3) : 0;
      const noise = (sensor()-.5)*.055;
      const value = Math.max(0, values[i] * (1+noise));
      return [key, missing ? { value: null, sampledAt: null, availableAt: null, source: 'missing' } : {
        value: key === 'saturation' ? Math.min(1, value) : Math.round(value * (family === 'conflict' && active && key === 'accepted' ? 1.35 : 1)),
        sampledAt: t, availableAt: t+delay, source: 'simulated',
      }];
    })) as EnrichedSample;
    return { requests, sample };
  });
  return { frames, onset, end, incident: ['collapse','partial','saturation','intermittent'].includes(family), family };
}

export function features(history: readonly Frame[], t: number, enriched: boolean): number[] {
  const baseline = mean(history.slice(Math.max(0,t-8), t).map(f => f.requests));
  const bins = [t,t-1,t-2,t-3,t-4,t-5].map(i => {
    const frame = history[i];
    const legacy = (frame.requests / Math.max(1,baseline)) - 1;
    if (!enriched) return [legacy];
    const v = metrics.map(key => {
      const r = frame.sample[key];
      return r.sampledAt === i && r.availableAt !== null && r.availableAt <= t ? r.value : null;
    });
    const ratio = (a: number|null,b: number|null) => a === null || b === null || b <= 0 ? 0 : a/b;
    const deficit = (a: number|null,b: number|null) => a === null || b === null || b <= 0 ? 0 : 1-a/b;
    return [legacy, deficit(v[2],v[0]), deficit(v[1],v[0]), ratio(v[3],v[1]), ratio(v[4],v[1]), (v[5] ?? 0)/Math.max(1,baseline), v[6] ?? 0, ...v.map(x => Number(x === null))];
  });
  return bins[0].flatMap((current,j) => [current, mean(bins.slice(0,3).map(x=>x[j])), mean(bins.map(x=>x[j])), current - mean(bins.slice(1).map(x=>x[j]))]);
}

export const persistence = (enriched: boolean): Score => x => enriched
  ? Math.max(0, x[4], x[8], x[12] * 2, x[16] * 3) + Math.max(0, x[5], x[9])
  : -x[1];

const split = (start: number, n: number, shifted: boolean, enriched: boolean) => Array.from({length:n},(_,i) =>
    families.slice(0, shifted ? 7 : 6).flatMap(f => {
      const e = episode(start+i,f);
      return e.frames.slice(6).map((_,j) => {
        const t = j+6;
        return { x:features(e.frames,t,enriched), y:Number(e.incident && t>=e.onset && t<e.end), family:f,
          recovery:e.incident && t>=e.end && t<e.end+4, sample:e.frames[t].sample,t };
      });
    })).flat();
export function freezeEnrichedDetector() {
  return {
    model: fitBoostedArtifact(split(3000,16,false,true)),
    threshold: -2.5072013877532293,
    controlThreshold: 0.21085931079514109,
  };
}

function run() {
  const result: Record<string,unknown> = {};
  for (const enriched of [false,true]) {
    const train = split(3000,16,false,enriched), calibration = split(6000,12,false,enriched), dev = split(9000,24,true,enriched);
    const logistic = fitLinearOrNeural(train,0), neural = fitLinearOrNeural(train,12), boosted = fitBoosted(train);
    const arms = { persistence:persistence(enriched), logistic, boosted, temporalMlp:neural,
      ensemble:(x:number[]) => (sigmoid(logistic(x))+sigmoid(boosted(x))+sigmoid(neural(x)))/3 };
    for (const [name,score] of Object.entries(arms)) {
      const negatives = calibration.filter(r=>!r.y).map(r=>score(r.x)).sort((a,b)=>b-a);
      const threshold = negatives[Math.floor(.016*negatives.length)];
      const counts = (rows:typeof dev) => {
        let tp=0,fn=0,fp=0,tn=0;
        for (const r of rows) if (score(r.x)>threshold) { if (r.y) tp++; else fp++; } else if (r.y) fn++; else tn++;
        return {tp,fn,fp,tn};
      };
      result[`${enriched?'enriched':'legacy'}:${name}`] = { threshold, overall:counts(dev), collapse:counts(dev.filter(r=>r.family==='collapse')),
        unseen:counts(dev.filter(r=>r.family==='intermittent')), recovery:counts(dev.filter(r=>r.recovery)) };
    }
    if (enriched) {
      let selected=0, inactiveSelections=0, conflictSelections=0;
      for (const r of dev) {
        const policy = assessEnrichedPolicy(r.sample,{asOf:r.t,maxAge:0,allowSimulated:true});
        if (policy.decision.kind !== 'investigate') continue;
        selected++; if (!r.y) inactiveSelections++; if (r.family==='conflict') conflictSelections++;
      }
      result.policy = {selected,inactiveSelections,conflictSelections};
    }
  }
  console.log(JSON.stringify(result,null,2));
}

if (process.argv[1]?.endsWith('enriched-benchmark.ts')) run();
