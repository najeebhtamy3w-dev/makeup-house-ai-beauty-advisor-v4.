import {normalizeIngredient,retrieveIngredientKnowledge} from './ingredient-knowledge.mjs';
const json=(x,status=200)=>new Response(JSON.stringify(x),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
function source(s){try{const u=new URL(s);return u.protocol==='https:'&&!u.username&&!u.password?u.href:null;}catch{return null;}}
export async function handleIngredientAdmin(request,env,staff,url){
 const match=url.pathname.match(/^\/v1\/ingredients\/([A-Za-z0-9_-]{1,80})$/);
 const interactions=url.pathname==='/v1/ingredient-interactions';
 const interactionReview=url.pathname.match(/^\/v1\/ingredient-interactions\/([A-Za-z0-9_-]{1,80})$/);
 if(url.pathname!=='/v1/ingredients'&&!match&&!interactions&&!interactionReview)return null;
 if(request.method==='GET'&&!match&&!interactions&&!interactionReview){const q=url.searchParams.get('q');if(!q||q.length>120)return json({error:'Invalid query'},400);return json({records:await retrieveIngredientKnowledge(env.DB,[q])});}
 if(staff.role!=='manager')return json({error:'Forbidden'},403);
 if(request.method!=='POST'&&request.method!=='PATCH')return json({error:'Method not allowed'},405);
 const reader=request.body?.getReader();if(!reader)return json({error:'Invalid body'},400);
 let raw='',size=0;const decoder=new TextDecoder();try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>8192){await reader.cancel();return json({error:'Too large'},413);}raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}finally{reader.releaseLock();}
 let x;try{x=JSON.parse(raw);}catch{return json({error:'Invalid JSON'},400);}
 if(match||interactionReview){
 if(request.method!=='PATCH'||!x||!['verified','rejected'].includes(x.status))return json({error:'Invalid review'},400);
 const table=match?'ingredient_knowledge':'ingredient_interactions',id=(match??interactionReview)[1];
 const guard=match?'':" AND (SELECT count(*) FROM ingredient_knowledge WHERE id IN (ingredient_a,ingredient_b) AND review_status='verified')=2";
 const result=await env.DB.batch([env.DB.prepare("UPDATE "+table+" SET review_status=?,reviewed_by=? WHERE id=? AND review_status='draft'"+(x.status==='verified'?guard:'')).bind(x.status,staff.id,id),env.DB.prepare("INSERT INTO audit_events(id,staff_id,action,entity_id) SELECT ?,?,?,? WHERE changes()=1").bind(crypto.randomUUID(),staff.id,table+'_'+x.status,id)]);
 return result[0].meta.changes===1?json({id,status:x.status}):json({error:'Review denied'},409);
 }
 if(request.method!=='POST')return json({error:'Method not allowed'},405);
 if(interactions){
 if(!x||![x.a,x.b].every(v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(v))||x.a===x.b||typeof x.precaution!=='string'||!x.precaution.trim()||x.precaution.length>1000||!source(x.sourceUrl))return json({error:'Invalid interaction'},400);
 const [a,b]=[x.a,x.b].sort(),id=crypto.randomUUID();
 const result=await env.DB.prepare("INSERT INTO ingredient_interactions(id,ingredient_a,ingredient_b,precaution,source_url) SELECT ?,?,?,?,? WHERE (SELECT count(*) FROM ingredient_knowledge WHERE id IN (?,?) AND review_status='verified')=2 ON CONFLICT(ingredient_a,ingredient_b) DO NOTHING").bind(id,a,b,x.precaution.trim(),source(x.sourceUrl),a,b).run();
 return result.meta.changes===1?json({id,status:'draft'},201):json({error:'Duplicate or unverified ingredient'},409);
 }
 if(!x||typeof x.name!=='string'||x.name.length>120||!normalizeIngredient(x.name)||!source(x.sourceUrl)||!x.facts||typeof x.facts!=='object'||Array.isArray(x.facts))return json({error:'Invalid ingredient'},400);
 const id=crypto.randomUUID();
 const result=await env.DB.prepare("INSERT INTO ingredient_knowledge(id,inci_name,normalized_name,source_url,facts_json) VALUES(?,?,?,?,?) ON CONFLICT(normalized_name) DO NOTHING").bind(id,x.name.trim(),normalizeIngredient(x.name),source(x.sourceUrl),JSON.stringify(x.facts)).run();
 return result.meta.changes===1?json({id,status:'draft'},201):json({error:'Duplicate ingredient'},409);
}
