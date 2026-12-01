import {retrieveHybridKnowledge} from './knowledge-hybrid.mjs';
import {normalizeArabicForRouting} from './scientific.mjs';
const words=s=>new Set(normalizeArabicForRouting(s).toLowerCase().match(/[\p{L}\p{N}]{3,}/gu)||[]);
// Ranking is not identity resolution. Preserve all verified records and compatibility rules.
export async function rankIngredientContext(db,query,context,{model,embed}){
 const q=words(query);
 const candidates=context.records.map(r=>({r,text:JSON.stringify([r.name,r.source,r.facts]).slice(0,2000)})).map(x=>({...x,score:[...words(x.text)].filter(w=>q.has(w)).length})).sort((a,b)=>b.score-a.score||a.r.id.localeCompare(b.r.id)).slice(0,15);
 if(!candidates.length)return context;
 const ids=await retrieveHybridKnowledge(db,{query,model,embed,records:candidates.map(x=>({id:'ingredient:'+x.r.id,revision:1,text:x.text,verified:true})),lexicalIds:candidates.filter(x=>x.score>0).map(x=>'ingredient:'+x.r.id),limit:15});
 const order=new Map(ids.map((id,i)=>[id,i]));
 return {...context,records:[...context.records].sort((a,b)=>(order.get('ingredient:'+a.id)??Infinity)-(order.get('ingredient:'+b.id)??Infinity)||0)};
}
