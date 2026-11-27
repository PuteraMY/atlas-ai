import artifact from './weights.json';
import {inspect, metrics, threshold, verified, type Citation, type Lane, type Metric, type Sample, type View} from './evidence';
export type {Citation, Metric, Sample} from './evidence';
export type Source = 'verified-ranker'|'verified-llm'|'safe-fallback'|'abstain';
export type Decision = {investigation:Metric|null; citations:Citation[]; source:Source; reason:string; explanation:string;
  uncertainty:string; rankScore:number|null};
type Rank = {metric:Metric;score:number};
type Ranker = (lanes:readonly Lane[])=>Rank[];
function decide(view:View,metric:Metric|null,source:Source,reason:string,rankScore:number|null=null):Decision {
  const citations=metric===null ? [] : verified(view,metric);
  if(!citations) throw Error('Unsupported investigation');
  const lane=view.lanes.find(l=>l.metric===metric);
  const explanation=metric && lane
    ? `Inspect ${metric}. The last ${lane.run} consecutive samples reached the ${threshold(metric)} threshold. Bins ${citations[0].bin} and ${citations[1].bin} recorded ${citations[0].value} and ${citations[1].value}.`
    : `Withheld a primary investigation (${reason.replaceAll('-', ' ')}).`;
  return {investigation:metric,citations,source,reason,rankScore,explanation,
    uncertainty:metric?'Temporal precedence supports a read-only check. The cause is unconfirmed.':'The available prefix does not distinguish a supported primary check.'};
}
function fallback(view:View):Decision {
  const only=view.candidates.length===1 ? view.candidates[0] : null;
  const metric=only && verified(view,only.metric) ? only.metric : null;
  return decide(view,metric,'safe-fallback',metric?'single-supported-lane':view.reason==='supported'?'fallback-multiple-lanes':view.reason);
}
export const safeFallback=(prefix:readonly Sample[])=>fallback(inspect(prefix));
const rank:Ranker=lanes=>lanes.map(l=>{
  const logit=l.features.reduce((sum,x,i)=>sum+x*artifact.weights[i+1],artifact.weights[0]);
  return {metric:l.metric,score:1/(1+Math.exp(-logit))};
}).sort((a,b)=>b.score-a.score);
export function assessHybrid(prefix:readonly Sample[],options:{ranker?:Ranker}={}):Decision{
  const view=inspect(prefix);
  if(!view.candidates.length)return decide(view,null,'abstain',view.reason);
  try{
    const proposals=(options.ranker??rank)(structuredClone(view.candidates));
    const top=proposals[0];
    if(!top || !metrics.includes(top.metric) || !Number.isFinite(top.score) || top.score<0 || top.score>1) return fallback(view);
    if(!verified(view,top.metric)||top.score<0.5)return decide(view,null,'abstain','insufficient-rank-support',top.score);
    return decide(view,top.metric,'verified-ranker','rank-and-observed-persistence-agree',top.score);
  } catch { return fallback(view); }
}
export type LanguageDecision=Decision & {llmAttempted:boolean;llmAccepted:boolean;llmMs:number|null;
  llmRaw:Metric|'abstain'|null;llmStatus:string;modelMs:number|null; allowed:Metric[]};
export async function assessLanguageHybrid(prefix:readonly Sample[], options:{port?:number;timeoutMs?:number}={}):Promise<LanguageDecision>{
  const view=inspect(prefix);
  // The language model sees the fitted ranker's ordering, never its score, labels or accepted answer.
  const ordered=rank(view.candidates).map(p=>view.candidates.find(l=>l.metric===p.metric)!);
  const allowed=ordered.map(l=>l.metric);
  const start=performance.now();
  let attempted=false,raw:Metric|'abstain'|null=null, modelMs:number|null=null;
  const result=(d:Decision,status:string):LanguageDecision=>({...d,llmAttempted:attempted,llmAccepted:d.source==='verified-llm',
    llmMs:attempted?performance.now()-start:null,llmRaw:raw,llmStatus:status,modelMs,allowed});
  if(!allowed.length)return result(decide(view,null,'abstain',view.reason),'no-call');
  const port=options.port??Number(process.env.ATLAS_PHASE6A_LLM_PORT);
  if(!Number.isInteger(port)||port<1||port>65535)return result(fallback(view),'unavailable');
  const timeout=options.timeoutMs??4500;
  if(!Number.isFinite(timeout)||timeout<1||timeout>4500)return result(fallback(view),'invalid-deadline');
  const signal=AbortSignal.timeout(Math.floor(timeout));
  try{
    attempted=true;
    const res=await fetch(`http://127.0.0.1:${port}/rank`,{method:'POST',redirect:'error',signal,
      headers:{'content-type':'application/json'},body:JSON.stringify({rows:ordered.map(l=>({metric:l.metric,run:l.run}))})});
    const size=Number(res.headers.get('content-length'));
    if(!res.ok||!size||size>512){await res.body?.cancel();return result(fallback(view),'invalid-response');}
    const body=await res.json();
    if(signal.aborted || performance.now()-start>=timeout)return result(fallback(view),'timeout');
    if(!['abstain',...allowed].includes(body.choice)|| !Number.isFinite(body.modelMs)||body.modelMs<0)
      return result(fallback(view),'invalid-response');
    raw=body.choice;modelMs=body.modelMs;
    if(raw==='abstain')return result(decide(view,null,'abstain','language-model-abstained'),'model-abstained');
    if(raw===null||!verified(view,raw))return result(fallback(view),'rejected');
    return result(decide(view,raw,'verified-llm','language-choice-verified-against-prefix'),'accepted');
  }catch{return result(fallback(view),signal.aborted?'timeout':'provider-error');}
}
