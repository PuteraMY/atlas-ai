// Reuse frozen component decisions at the identical origin. No redundant language generation.
import { readFileSync } from 'node:fs';
import type { Frame } from '../ml/features';
import type { Decision, LanguageDecision } from '../hybrid/inference';
import { combineHybridResults } from '../hybrid/combined';
import { canonicalInstant } from '../hybrid/transport';
type Fusion = Parameters<typeof combineHybridResults>[1];
const [representation, numeric, rank, language] = process.argv.slice(2);
if (!['raw','canonical-utc'].includes(representation)) throw Error('Unknown representation');
const read = (path:string|URL)=>JSON.parse(readFileSync(path,'utf8'));
function indexed<T extends {id:string}>(rows:T[]) {
  const map=new Map(rows.map(r=>[r.id,r]));
  if(map.size!==rows.length) throw Error('Duplicate episode');
  return map;
}
const episodes:{id:string;samples:Frame[]}[]=read(new URL('inputs.json',import.meta.url));
const nums=indexed<{id:string;frames:{fusion:Fusion}[]}>(read(numeric));
const ranks=indexed<{id:string;decision:Decision}>(read(rank));
const llms=indexed<{id:string;decision:LanguageDecision}>(read(language));
if([nums,ranks,llms].some(m=>m.size!==episodes.length)) throw Error('Incomplete component data');
const results=episodes.map(({id,samples})=>{
  const prefix=samples.slice(0,18).map(r=>{
    if(representation==='raw') return r;
    const time=canonicalInstant(r.time);
    if(!time) throw Error('Invalid wire timestamp');
    return {...r,time};
  });
  // Detector frame 0 is the prefix ending at bin 5. Routing ends at bin 17.
  const decision=combineHybridResults(prefix,nums.get(id)!.frames[12].fusion,ranks.get(id)!.decision,llms.get(id)!.decision);
  return {id,decision};
});
console.log(JSON.stringify(results));
