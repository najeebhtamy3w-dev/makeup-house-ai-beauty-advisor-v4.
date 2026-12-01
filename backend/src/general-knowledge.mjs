import {retrieveHybridKnowledge} from './knowledge-hybrid.mjs';
import {normalizeArabicForRouting} from './scientific.mjs';
const tokens=s=>[...new Set(normalizeArabicForRouting(s).toLowerCase().match(/[\p{L}\p{N}]{3,}/gu)||[])].slice(0,8);
// Discover verified ingredient facts independently of selected products.
// Discovery candidates are not product ingredients or compatibility evidence.
export async function discoverGeneralKnowledge(db,query,{model,embed}={}){
 const terms=tokens(query);if(!terms.length)return [];
 const clauses=terms.map(()=>"(normalized_name LIKE ? OR lower(facts_json) LIKE ?)").join(' OR ');
 const args=terms.flatMap(t=>['%'+t+'%','%'+t+'%']);
 const result=await db.prepare("SELECT id,inci_name,source_url,facts_json FROM ingredient_knowledge WHERE review_status='verified' AND ("+clauses+") ORDER BY id LIMIT 15").bind(...args).all();
 const records=[];
 for(const row of result.results||[]){try{const u=new URL(row.source_url),facts=JSON.parse(row.facts_json);if(u.protocol!=='https:'||u.username||u.password||!facts||typeof facts!=='object'||Array.isArray(facts))continue;const text=JSON.stringify([row.inci_name,u.href,facts]);if(text.length>2000)continue;records.push({id:'general-ingredient:'+row.id,name:row.inci_name,source:u.href,facts,text,scope:'ingredient_background_only'});}catch{}}
 if(!records.length)return [];
 const lexical=records.map(r=>({id:r.id,score:terms.filter(t=>normalizeArabicForRouting(r.text).toLowerCase().includes(t)).length})).sort((a,b)=>b.score-a.score||a.id.localeCompare(b.id)).map(r=>r.id);
 const ids=embed?await retrieveHybridKnowledge(db,{query,model,embed,records:records.map(r=>({id:r.id,revision:1,text:r.text,verified:true})),lexicalIds:lexical,limit:5}):lexical.slice(0,5);
 return ids.map(id=>records.find(r=>r.id===id)).map(({text,...r})=>r);
}
