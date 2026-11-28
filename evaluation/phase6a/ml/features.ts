export const metrics = ['latency', 'errors', 'cpu', 'requests'] as const;
export type Metric = typeof metrics[number];
export type Frame = Readonly<{ time: string } & Record<Metric, number | null>>;
export const limits = [450, 5, 85] as const;
export const horizons = [1, 3, 6] as const;
const scales = [450, 5, 85, 1000];
const clip = (n: number) => Math.max(-8, Math.min(8, n));
const avg = (x: number[]) => x.length ? x.reduce((a, b) => a + b, 0) / x.length : 0;
function median(x: number[]) {
  const sorted = [...x].sort((a,b)=>a-b);
  return sorted.length ? (sorted[Math.floor(sorted.length/2)] + sorted[Math.floor((sorted.length-1)/2)]) / 2 : 0;
}
export function valid(v: unknown): v is number { return typeof v === 'number' && Number.isFinite(v) && v >= 0; }
export function usable(window: readonly Frame[]) {
  const last = window.at(-1);
  return window.length >= 3 && !!last && metrics.slice(0,3).every(m =>
    valid(last[m]) && window.slice(-3).filter(f=>valid(f[m])).length >= 2);
}
export function reference(rows: readonly Frame[], m: Metric) {
  const n = Math.max(1, Math.min(8, Math.floor(rows.length / 2)));
  return median(rows.slice(0,n).map(r=>r[m]).filter(valid));
}
export function features(rows: readonly Frame[]) {
  const result: number[] = [];
  for (const [i,m] of metrics.entries()) {
    const values = rows.map(r=>valid(r[m]) ? clip(r[m] / scales[i]) : null);
    const base = reference(rows,m) / scales[i];
    const last = values.at(-1) ?? base;
    const filled = values.map(v=>v ?? base);
    const recent = filled.slice(-6);
    const changes = recent.slice(1).map((v,k)=>v-recent[k]);
    const top = Math.max(last,...recent);
    const bottom = Math.min(last,...recent);
    const previous = filled.slice(-8,-3);
    // Normalized causal lags and an explicit channel mask preserve abrupt reversals and missing data.
    const lags = [0,1,2,3,5,7].map(k=>filled.at(-1-k) ?? base);
    const reversals = changes.slice(1).filter((d,j)=>d*changes[j] < 0).length;
    result.push(last,base,last-base,avg(recent)-base,avg(previous)-base,top-base,bottom-base,top-last,
      last-(filled.at(-2) ?? last),avg(filled.slice(-2))-avg(filled.slice(-5,-2)),avg(changes.map(Math.abs)),
      reversals/4,avg(recent.map(v=>Number(v>=1))),values.slice(-6).filter(v=>v===null).length/6,
      ...lags.map(v=>v-base));
  }
  return result.map(clip);
}
export function baseline(rows: readonly Frame[], mode: 'rules'|'chronology') {
  const last = rows.at(-1);
  const raw = metrics.slice(0,3).map((m,i)=>last && valid(last[m]) ? last[m]/limits[i] : 0);
  const end = Math.max(...raw);
  const sequences = metrics.slice(0,3).map((m,i)=>rows.slice(-6).map(r=>valid(r[m]) ? r[m]/limits[i] : null));
  const ranks = sequences.map((s,i)=>{
    const recent = s.slice(-3).filter(valid);
    return raw[i]>=1 && recent.filter(v=>v>=1).length>=2 ? raw[i] : 0;
  });
  const alarm = mode==='rules' ? end >= 1 : Math.max(...ranks)>=1;
  const future = horizons.map(h=>mode==='rules' ? alarm : sequences.some(s=>{
    const a=s.slice(-6,-3).filter(valid), b=s.slice(-3).filter(valid);
    return a.length>0 && b.length>0 && median(b) + Math.max(0,median(b)-median(a))*(h+1)/3 >= 1;
  }));
  return [Number(alarm),...future.map(Number)];
}
