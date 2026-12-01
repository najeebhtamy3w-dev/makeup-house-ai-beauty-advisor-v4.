import {lookupIngredient} from './ingredients-research.mjs';
import {normalizeIngredient} from './ingredient-knowledge.mjs';
const json=(x,status=200)=>new Response(JSON.stringify(x),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
export async function handleIngredientImport(request,env,staff,url,fetcher=fetch){
 if(url.pathname!=='/v1/research/ingredients/import')return null;
 if(staff.role!=='manager')return json({error:'Forbidden'},403);
 if(request.method!=='POST')return json({error:'Method not allowed'},405);
 if(env.RESEARCH_ENABLED!=='true')return json({error:'Research unavailable'},503);
 const name=url.searchParams.get('name'),cid=Number(url.searchParams.get('cid'));
 if(!name||!normalizeIngredient(name)||name.length>120||/[\u0000-\u001f]/.test(name)||!Number.isSafeInteger(cid)||cid<=0)return json({error:'Invalid identity'},400);
 let candidates;try{candidates=await lookupIngredient(name,fetcher);}catch{return json({error:'Source unavailable'},502);}
 const match=candidates.find(x=>x.cid===cid);
 if(!match)return json({error:'Candidate not found'},404);
 const id=crypto.randomUUID();
 const facts={cid:match.cid,formula:match.formula,molecularWeight:match.molecularWeight,iupacName:match.iupacName,scope:'chemical_identity_only',identityMapping:'requires_manual_review'};
 const result=await env.DB.prepare("INSERT INTO ingredient_knowledge(id,inci_name,normalized_name,source_url,facts_json) VALUES(?,?,?,?,?) ON CONFLICT(normalized_name) DO NOTHING").bind(id,name.trim(),normalizeIngredient(name),match.sourceUrl,JSON.stringify(facts)).run();
 return result.meta.changes===1?json({id,status:'draft'},201):json({error:'Duplicate ingredient'},409);
}
