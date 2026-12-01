import {normalizeIngredient,retrieveIngredientKnowledge} from './ingredient-knowledge.mjs';
const json=(x,status=200)=>new Response(JSON.stringify(x),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
function source(s){try{const u=new URL(s);return u.protocol==='https:'&&!u.username&&!u.password?u.href:null;}catch{return null;}}
export async function handleIngredientAdmin(request,env,staff,url){
 if(url.pathname!=='/v1/ingredients')return null;
 if(request.method==='GET'){const q=url.searchParams.get('q');if(!q||q.length>120)return json({error:'Invalid query'},400);return json({records:await retrieveIngredientKnowledge(env.DB,[q])});}
 if(staff.role!=='manager')return json({error:'Forbidden'},403);
 if(request.method!=='POST')return json({error:'Method not allowed'},405);
 const reader=request.body?.getReader();if(!reader)return json({error:'Invalid body'},400);
 let raw='',size=0;const decoder=new TextDecoder();try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>8192){await reader.cancel();return json({error:'Too large'},413);}raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}finally{reader.releaseLock();}
 let x;try{x=JSON.parse(raw);}catch{return json({error:'Invalid JSON'},400);}
 if(!x||typeof x.name!=='string'||x.name.length>120||!normalizeIngredient(x.name)||!source(x.sourceUrl)||!x.facts||typeof x.facts!=='object'||Array.isArray(x.facts))return json({error:'Invalid ingredient'},400);
 const id=crypto.randomUUID();
 const result=await env.DB.prepare("INSERT INTO ingredient_knowledge(id,inci_name,normalized_name,source_url,facts_json) VALUES(?,?,?,?,?) ON CONFLICT(normalized_name) DO NOTHING").bind(id,x.name.trim(),normalizeIngredient(x.name),source(x.sourceUrl),JSON.stringify(x.facts)).run();
 return result.meta.changes===1?json({id,status:'draft'},201):json({error:'Duplicate ingredient'},409);
}
