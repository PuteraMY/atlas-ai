import { incidentThresholds } from '../../../src/engine';

export const metrics = ['latency', 'errors', 'cpu'] as const;
export type Metric = typeof metrics[number];
export type Sample = Readonly<Record<Metric | 'requests', number | null> & { time: string }>;
export type Citation = {bin: number; metric: Metric; value: number};
export type Lane = {metric: Metric; run: number; onset: number; current: number; drift: number; features: number[]};
export type View = {rows: readonly Sample[]; offset: number; lanes: Lane[]; candidates: Lane[]; reason: string};
export const threshold = (m: Metric) => incidentThresholds[m];

function clock(value: string) {
  if (/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) {
    const [hour, minute] = value.split(':').map(Number);
    return (60 * hour + minute) * 60_000;
  }
  return typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(value)
    ? Date.parse(value) : NaN;
}
function valid(row: Sample | undefined, m: Metric | 'requests') {
  const n = row?.[m];
  return typeof n === 'number' && Number.isFinite(n) && n >= 0 && ((m !== 'errors' && m !== 'cpu') || n <= 100);
}
export function inspect(prefix: readonly Sample[]): View {
  const rows = prefix.slice(-24), offset = prefix.length - rows.length, end = rows.length - 1;
  const refuse = (reason: string): View => ({rows, offset, lanes: [], candidates: [], reason});
  if (rows.length < 3) return refuse('short-window');
  const times = rows.map(r => clock(r?.time));
  if (times.some((time,i) => !Number.isFinite(time) || (i > 0 && time - times[i-1] !== 300_000))) return refuse('invalid-cadence');
  if (rows.slice(-3).some(row => ![...metrics, 'requests' as const].every(m => valid(row,m)))) return refuse('missing-or-invalid-recent-evidence');
  const lanes = metrics.map(metric => {
    const cut = threshold(metric);
    let run = 0;
    while (end-run >= 0 && valid(rows[end-run],metric) && rows[end-run][metric]! >= cut) run++;
    const current = rows[end][metric]!;
    const drift = (current - rows[end-2][metric]!) / cut;
    return {metric, run, onset:end-run+1, current, drift, features:[] as number[]};
  });
  for (const lane of lanes) {
    const competing = Math.max(...lanes.filter(l=>l!==lane).map(l=>l.run));
    lane.features = [Math.min(lane.run,8)/8, Math.max(-1,Math.min(1,(lane.run-competing)/5)),
      Math.max(-1,Math.min(1,lane.drift)), Math.min(1,Math.max(-1,lane.current/threshold(lane.metric)-1))];
  }
  const active = lanes.filter(l=>l.run>=2);
  if (!active.length) return {...refuse('no-sustained-current-breach'), lanes};
  const ordered = [...active].sort((a,b)=> b.run-a.run);
  const first=ordered[0];
  let reason = '';
  if (ordered[1]?.run === first.run) reason = 'unresolved-concurrent-onset';
  // A gap at the onset can make the apparent temporal lead unobservable.
  if (active.some(l=>l.onset>0 && !valid(rows[l.onset-1],l.metric))) reason = 'unobserved-onset';
  if (first.drift < -0.035) reason = 'declining-primary-signal';
  const before = rows[Math.max(0,first.onset-1)].requests;
  if (first.metric==='cpu' && active.length===1 && before!==null && before>0 &&
      rows[end].requests! > 1.25*before && first.drift <= 0.10) reason='cpu-and-load-rise-without-service-impact';
  return {rows, offset, lanes, candidates:reason?[]:active, reason:reason || 'supported'};
}
export function verified(view: View, metric: Metric): Citation[] | null {
  const chosen=view.candidates.find(l=>l.metric===metric);
  if (!chosen || view.candidates.some(l=>l!==chosen && l.run>=chosen.run)) return null;
  const end=view.rows.length-1;
  const citations = [end-1,end].map(i=>({bin:view.offset+i, metric, value:view.rows[i][metric]!}));
  return citations.every(c=>Number.isFinite(c.value) && c.value >= threshold(metric)) ? citations : null;
}
