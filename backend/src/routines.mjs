import {advisorReviewedSaveGuard} from './advisor-reviewed-save.mjs';
import {localRoutineSensitivitySnapshot} from './customer-memory.mjs';
import {assessIndividualSuitability} from './individual-suitability.mjs';
import {ingredientContext} from './ingredient-context.mjs';
import {normalizeIngredient} from './ingredient-knowledge.mjs';
const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
const idPattern=/^[A-Za-z0-9_-]{1,80}$/;
const text=(value,max,empty=false)=>typeof value==='string'&&value.length<=max&&(empty||value.trim().length>0)&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value);
export function validateRoutineInput(input){
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length!==5||Object.keys(input).some(k=>!['title','period','steps','notes','expectedRevision'].includes(k)))return null;
 if(!text(input.title,120)||!text(input.notes,600,true)||!['morning','evening','hair','scalp','general'].includes(input.period)||!Number.isSafeInteger(input.expectedRevision)||input.expectedRevision<0||input.expectedRevision>=2147483647)return null;
 if(!Array.isArray(input.steps)||input.steps.length<1||input.steps.length>8)return null;
 const seen=new Set(),steps=[];
 for(const step of input.steps){
 if(!step||typeof step!=='object'||Array.isArray(step)||Object.keys(step).length!==4||Object.keys(step).some(k=>!['productId','productRevision','instructions','frequency'].includes(k)))return null;
 if(typeof step.productId!=='string'||!idPattern.test(step.productId)||seen.has(step.productId)||!Number.isSafeInteger(step.productRevision)||step.productRevision<1||!text(step.instructions,400)||!text(step.frequency,120))return null;
 seen.add(step.productId);steps.push({productId:step.productId,productRevision:step.productRevision,instructions:step.instructions.trim(),frequency:step.frequency.trim()});
 }
 return {expectedRevision:input.expectedRevision,plan:{title:input.title.trim(),period:input.period,steps,notes:input.notes.trim()}};
}
async function read(request){
 const reader=request.body?.getReader();if(!reader)return null;
 let length=0,raw='';const decoder=new TextDecoder();
 try{while(true){const {done,value}=await reader.read();if(done)break;length+=value.length;if(length>16384){await reader.cancel();return null;}raw+=decoder.decode(value,{stream:true});}return JSON.parse(raw+decoder.decode());}catch{return null;}finally{reader.releaseLock();}
}
function profileFrom(row){
 let profile;try{profile=JSON.parse(row.cosmetic_profile_json??'{}');}catch{return null;}
 if(!profile||typeof profile!=='object'||Array.isArray(profile))return null;
 const allowed=['skin_type','hair_type','scalp_characteristics','goals','reported_sensitivities','reported_reactions','current_products','preferences'];
 for(const key of allowed)if(profile[key]!==undefined&&(typeof profile[key]!=='string'||profile[key].length>500))return null;
 return Object.fromEntries(allowed.filter(key=>profile[key]!==undefined).map(key=>[key,profile[key]]));
}
export async function validateRoutineDraft(db,plan,profile){
 const products=[],problems=[];
 for(const step of plan.steps){
 const product=await db.prepare("SELECT id,name,revision,ingredients_json FROM products WHERE id=? AND review_status='verified'").bind(step.productId).first();
 if(!product)problems.push({productId:step.productId,reason:'product_not_verified'});
 else if(product.revision!==step.productRevision)problems.push({productId:step.productId,reason:'product_revision_changed'});
 else products.push(product);
 }
 const suitability=assessIndividualSuitability(products,profile);
 for(const product of suitability.products)if(product.status==='reported_sensitivity_match')problems.push({productId:product.productId,reason:'reported_sensitivity_match'});
 const ingredients=await ingredientContext(db,products);
 const overlaps=new Map();
 for(const product of products){let names=[];try{const parsed=JSON.parse(product.ingredients_json);if(Array.isArray(parsed))names=[...new Set(parsed.map(normalizeIngredient).filter(Boolean))];}catch{}
 for(const name of names){const ids=overlaps.get(name)??[];ids.push(product.id);overlaps.set(name,ids);}}
 return {status:problems.length?'blocked':'requires_review',problems,aiGenerated:false,scientificVerified:false,productIdentities:products.map(p=>({id:p.id,name:p.name,revision:p.revision})),suitability,ingredientCoverage:ingredients.coverageDetails,compatibility:ingredients.compatibility,overlappingIngredients:[...overlaps].filter(([,ids])=>ids.length>1).slice(0,50).map(([name,productIds])=>({name,productIds})),currentProductsCompatibility:'not_verified',limitation:'Manual draft only. Product identity, revision and exact sensitivity checks are partial safeguards, not approval of instructions, frequency, formulation compatibility or individual safety. Existing free-text current products need separate identity confirmation. No AI generation or scientific approval has occurred.'};
}
async function contextUnchanged(db,customerId,rawProfile,plan,checkProducts=true,memory=null){
 const predicates=checkProducts?plan.steps.map(()=>"EXISTS(SELECT 1 FROM products WHERE id=? AND revision=? AND review_status='verified')"):[];
 const args=checkProducts?plan.steps.flatMap(step=>[step.productId,step.productRevision]):[];
 if(memory)predicates.push(memory.sql);
 const row=await db.prepare('SELECT id FROM customers WHERE id=? AND cosmetic_profile_json IS ?'+(predicates.length?' AND '+predicates.join(' AND '):'')).bind(customerId,rawProfile??null,...args,...(memory?.args??[])).first();
 return !!row;
}
export async function handleRoutines(request,env,staff,url){
 const match=url.pathname.match(/^\/v1\/customers\/([A-Za-z0-9_-]{1,80})\/routines(?:\/([A-Za-z0-9_-]{1,80}))?(?:\/(validation))?$/);
 if(!match)return null;
 if(staff.role!=='manager')return json({error:'Forbidden'},403);
 const [,customerId,routineId,validationOnly]=match;
 if((validationOnly&&!routineId)||!['GET','PUT'].includes(request.method)||(request.method==='PUT'&&(!routineId||validationOnly)))return json({error:'Method not allowed'},405);
 try{
 const customer=await env.DB.prepare('SELECT cosmetic_profile_json FROM customers WHERE id=?').bind(customerId).first();
 if(!customer)return json({error:'Customer not found'},404);
 const profile=profileFrom(customer);if(!profile)return json({error:'Invalid stored cosmetic profile'},503);
 if(request.method==='GET'&&!routineId){
 const cursor=url.searchParams.get('before');if(cursor!==null&&!/^[1-9][0-9]{0,14}$/.test(cursor))return json({error:'Invalid cursor'},400);
 const rows=await env.DB.prepare('SELECT rowid AS cursor,id,status,origin,revision,created_at,updated_at FROM routines WHERE customer_id=? AND staff_id=? AND rowid<? ORDER BY rowid DESC LIMIT 30').bind(customerId,staff.id,cursor===null?Number.MAX_SAFE_INTEGER:Number(cursor)).all();
 return json({routines:rows.results.map(({cursor,...row})=>({...row,scientificVerified:false})),nextCursor:rows.results.length===30?String(rows.results.at(-1).cursor):null});
 }
 const existing=await env.DB.prepare('SELECT id,plan_json,status,origin,revision,created_at,updated_at FROM routines WHERE id=? AND customer_id=? AND staff_id=?').bind(routineId,customerId,staff.id).first();
 if(request.method==='GET'&&!existing)return json({error:'Routine not found'},404);
 const memory=env.AI_CUSTOMER_MEMORY_ENABLED==='true'?await localRoutineSensitivitySnapshot(env.DB,staff,customerId):null;
 if(memory?.error)return json({error:'Routine safety context unavailable'},memory.error);
 // Exact entries from either source are precautions, not diagnoses. Memory
 // corrections replace prior memory versions, never erase the separate profile.
 const safetyProfile=memory?.value?{...profile,reported_sensitivities:[profile.reported_sensitivities,memory.value].filter(Boolean).join(';')}:profile;
 if(request.method==='GET'){
 let parsed;try{parsed=validateRoutineInput({...JSON.parse(existing.plan_json),expectedRevision:existing.revision});}catch{}
 if(!parsed||existing.origin!=='manual_draft')return json({error:'Legacy routine requires explicit review'},409);
 const validation=await validateRoutineDraft(env.DB,parsed.plan,safetyProfile);
 if(!await contextUnchanged(env.DB,customerId,customer.cosmetic_profile_json,parsed.plan,validation.status!=='blocked',memory))return json({error:'Routine safety context changed'},409);
 if(validationOnly)return json({id:routineId,revision:existing.revision,validation});
 const {plan_json,...routine}=existing;return json({routine:{...routine,plan:parsed.plan,scientificVerified:false},validation});
 }
 const input=validateRoutineInput(await read(request));if(!input)return json({error:'Invalid routine draft'},400);
 const {plan,expectedRevision}=input,encoded=JSON.stringify(plan);
 const attemptedScope=url.searchParams.get('advisorConsultationId');
 const reviewGuard=attemptedScope===null?null:await advisorReviewedSaveGuard(env.DB,staff,customerId,attemptedScope,plan.steps);
 if(reviewGuard?.error)return json({error:'Current advisor routine scope unavailable'},reviewGuard.error);
 const guardCurrent=async()=>!reviewGuard||!!await env.DB.prepare('SELECT 1 AS ok WHERE '+reviewGuard.sql).bind(...reviewGuard.args).first();

 // Resource identity and expected revision make retried writes idempotent.
 if(existing&&existing.origin==='manual_draft'&&existing.status==='draft'&&existing.revision===expectedRevision+1&&existing.plan_json===encoded){
 const validation=await validateRoutineDraft(env.DB,plan,safetyProfile);if(!await guardCurrent()||!await contextUnchanged(env.DB,customerId,customer.cosmetic_profile_json,plan,validation.status!=='blocked',memory))return json({error:'Routine safety context changed'},409);return validation.status==='blocked'||reviewGuard&&validation.compatibility.status==='precautions_found'?json({error:'Routine safety context changed',validation},422):json({id:routineId,revision:existing.revision,status:'draft',origin:'manual_draft',idempotent:true,validation});
 }
 if((expectedRevision===0&&existing)||(expectedRevision>0&&(!existing||existing.revision!==expectedRevision||existing.status!=='draft')))return json({error:'Routine or revision conflict'},409);
 const validation=await validateRoutineDraft(env.DB,plan,safetyProfile);
 if(validation.status==='blocked'||reviewGuard&&validation.compatibility.status==='precautions_found'){
 if(!await guardCurrent())return json({error:'Advisor routine scope changed'},409);
 if(memory&&!await contextUnchanged(env.DB,customerId,customer.cosmetic_profile_json,plan,false,memory))return json({error:'Routine safety context changed'},409);
 return json({error:'Routine blocked by product identity, revision or reported sensitivity',validation},422);
 }
 const writeToken=crypto.randomUUID();
 const checks=plan.steps.map(()=>"EXISTS(SELECT 1 FROM products WHERE id=? AND revision=? AND review_status='verified')").join(' AND ');
 const productArgs=plan.steps.flatMap(step=>[step.productId,step.productRevision]);
 const customerCheck='EXISTS(SELECT 1 FROM customers WHERE id=? AND cosmetic_profile_json IS ?)'+(memory?' AND '+memory.sql:'')+(reviewGuard?' AND '+reviewGuard.sql:'');
 const safetyArgs=[customerId,customer.cosmetic_profile_json??null,...(memory?.args??[]),...(reviewGuard?.args??[]),...productArgs];
 const change=expectedRevision===0?
 env.DB.prepare(`INSERT OR IGNORE INTO routines(id,customer_id,staff_id,plan_json,status,origin,revision,write_token,updated_at) SELECT ?,?,?,?,'draft','manual_draft',1,?,CURRENT_TIMESTAMP WHERE ${customerCheck} AND ${checks}`).bind(routineId,customerId,staff.id,encoded,writeToken,...safetyArgs):
 env.DB.prepare(`UPDATE routines SET plan_json=?,origin='manual_draft',revision=revision+1,write_token=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND customer_id=? AND staff_id=? AND revision=? AND status='draft' AND ${customerCheck} AND ${checks}`).bind(encoded,writeToken,routineId,customerId,staff.id,expectedRevision,...safetyArgs);
 const guard='EXISTS(SELECT 1 FROM routines WHERE id=? AND customer_id=? AND staff_id=? AND write_token=?)';
 const args=[routineId,customerId,staff.id,writeToken];
 const statements=[change,env.DB.prepare(`DELETE FROM routine_products WHERE routine_id=? AND ${guard}`).bind(routineId,...args)];
 for(const step of plan.steps)statements.push(env.DB.prepare(`INSERT INTO routine_products(routine_id,product_id,product_revision) SELECT ?,?,? WHERE ${guard}`).bind(routineId,step.productId,step.productRevision,...args));
 statements.push(env.DB.prepare(`INSERT INTO audit_events(id,staff_id,action,entity_id) SELECT ?,?,?,? WHERE ${guard}`).bind(crypto.randomUUID(),staff.id,expectedRevision===0?'routine_draft_created':'routine_draft_updated',routineId,...args));
 const result=await env.DB.batch(statements);
 if(result[0].meta.changes!==1)return json({error:'Routine, product or customer context changed'},409);
 return json({id:routineId,revision:expectedRevision+1,status:'draft',origin:'manual_draft',validation},expectedRevision===0?201:200);
 }catch{return json({error:'Routine storage unavailable; verify schema and retry safely'},503);}
}
