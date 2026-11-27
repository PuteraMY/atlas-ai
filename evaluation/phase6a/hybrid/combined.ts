// All four components must agree before a concrete decision is attributed to fusion.
// The scoring harness may reuse component outputs from the same prefix to avoid a second decode.
import { predict } from '../ml/inference';
import { inspect, verified } from './evidence';
import { assessHybrid, assessLanguageHybrid, safeFallback, type Decision, type LanguageDecision, type Sample } from './inference';

type Fusion = Pick<ReturnType<typeof predict>, 'decision'|'probability'>;
type CombinedSource = 'combined-verified'|'safe-fallback'|'abstain';
export type Combined = Omit<Decision,'source'> & {
  source:CombinedSource; detectorDecision:Fusion['decision']; detectorProbability:number|null;
  llmAttempted:boolean; llmAccepted:boolean; llmStatus:string; llmMs:number|null;
};
export function combineHybridResults(prefix:readonly Sample[], fusion:Fusion, ranked:Decision, language:LanguageDecision|null):Combined {
  const view=inspect(prefix);
  const used=fusion.decision==='alert' && ranked.source==='verified-ranker' && view.candidates.length ? language : null;
  const metadata={detectorDecision:fusion.decision,detectorProbability:fusion.probability,
    llmAttempted:used?.llmAttempted??false,llmStatus:used?.llmStatus??'no-call',llmMs:used?.llmMs??null};
  const refuse=(reason:string):Combined=>({...metadata,investigation:null,source:'abstain',citations:[],reason,
    rankScore:ranked.rankScore,llmAccepted:false,explanation:`Withheld a combined investigation (${reason.replaceAll('-',' ')}).`,
    uncertainty:'A required component did not support a common primary investigation.'});
  if(!view.candidates.length)return refuse(view.reason);
  if(fusion.decision!=='alert'||fusion.probability===null||!Number.isFinite(fusion.probability)||
      fusion.probability<0||fusion.probability>1)return refuse('detector-did-not-confirm');
  if(ranked.source!=='verified-ranker'||!ranked.investigation||!verified(view,ranked.investigation))return refuse('ranker-did-not-confirm');
  if(language && ['provider-error','timeout','invalid-response','invalid-deadline','unavailable'].includes(language.llmStatus)) {
    const fallback=safeFallback(prefix);
    return {...fallback,...metadata,source:'safe-fallback',llmAccepted:false};
  }
  if(!language || !language.llmAttempted || !language.llmAccepted || language.source!=='verified-llm'||
      language.llmRaw!==ranked.investigation || language.investigation!==ranked.investigation)
    return refuse('language-ranker-disagreement');
  const citations=verified(view,ranked.investigation)!;
  if(![ranked,language].every(d=>d.citations.length===citations.length && citations.every((c,i)=>
    c.bin===d.citations[i].bin && c.value===d.citations[i].value && c.metric===d.citations[i].metric)))return refuse('citation-mismatch');
  return {...ranked,...metadata,citations,source:'combined-verified',reason:'fusion-ranker-language-and-evidence-agree',
    llmAccepted:true,explanation:ranked.explanation+' The fused detector signaled an incident, and both selectors proposed this investigation.'};
}
export async function assessCombinedHybrid(prefix:readonly Sample[],options:Parameters<typeof assessLanguageHybrid>[1]={}) {
  const fusion=predict(prefix,'fusion'), ranked=assessHybrid(prefix);
  const language=fusion.decision==='alert' && ranked.source==='verified-ranker'
    ? await assessLanguageHybrid(prefix,options) : null;
  return combineHybridResults(prefix,fusion,ranked,language);
}
