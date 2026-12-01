import {retrieveHybridKnowledge} from './knowledge-hybrid.mjs';
import {normalizeArabicForRouting} from './scientific.mjs';
const words=s=>new Set(normalizeArabicForRouting(s).toLowerCase().match(/[\p{L}\p{N}]{3,}/gu)||[]);
// Reorder only: never discard opposing evidence or change claim identity.
export async function rankScientificEvidence(db,query,evidence,{model,embed}){
 const q=words(query);
 const scored=evidence.map(e=>({e,score:[...words(e.claim)].filter(w=>q.has(w)).length}));
 const candidates=scored.sort((a,b)=>b.score-a.score||a.e.id.localeCompare(b.e.id)).slice(0,15);
 const ids=await retrieveHybridKnowledge(db,{query,model,embed,records:candidates.map(({e})=>({id:e.id,revision:e.revision,text:e.claim,verified:true})),lexicalIds:candidates.filter(x=>x.score>0).map(x=>x.e.id),limit:15});
 const order=new Map(ids.map((id,i)=>[id,i]));
 return [...evidence].sort((a,b)=>(order.get(a.id)??Infinity)-(order.get(b.id)??Infinity)||0);
}
