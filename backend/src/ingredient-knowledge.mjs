export function normalizeIngredient(name){return typeof name==='string'?name.normalize('NFKC').trim().toLowerCase().replace(/\s+/g,' '):'';}
export async function retrieveIngredientKnowledge(db,names){
 const records=[];
 for(const name of [...new Set(names.map(normalizeIngredient).filter(Boolean))].slice(0,50)){
 const row=await db.prepare("SELECT id,inci_name,source_url,facts_json FROM ingredient_knowledge WHERE normalized_name=? AND review_status='verified'").bind(name).first();
 if(!row)continue;
 try{const url=new URL(row.source_url),facts=JSON.parse(row.facts_json);if(url.protocol==='https:'&&!url.username&&!url.password&&facts&&typeof facts==='object'&&!Array.isArray(facts))records.push({id:row.id,name:row.inci_name,source:url.href,facts});}catch{}
 }
 return records;
}
