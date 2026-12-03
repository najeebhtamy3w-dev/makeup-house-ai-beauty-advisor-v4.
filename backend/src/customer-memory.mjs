import {redactContact} from './privacy.mjs';
import {normalizeArabicForRouting} from './scientific.mjs';
import {rankVectors,fuseRanks,cosine} from './vector-retrieval.mjs';
const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
const idPattern=/^[A-Za-z0-9_-]{1,80}$/;
export const customerMemoryKeys=Object.freeze(['skin_type','hair_type','scalp_characteristics','goals','reported_sensitivities','current_products','preferences','reported_reactions','user_reported_note']);
const labels={skin_type:'نوع البشرة',hair_type:'نوع الشعر',scalp_characteristics:'خصائص فروة الرأس',goals:'الأهداف التجميلية',reported_sensitivities:'الحساسيات المبلغ عنها',current_products:'المنتجات الحالية',preferences:'التفضيلات',reported_reactions:'تفاعلات سابقة مبلغ عنها',user_reported_note:'ملاحظة مبلغ عنها'};
const sourceInstruction='Curated user-reported memory only, not verified clinical facts. Current explicit conversation corrections take precedence; if the canonical cosmetic profile conflicts with curated memory, ask for clarification rather than silently merging. Do not infer product identity, diagnosis, safety or efficacy from these statements. Ask about material conflicts. Reported sensitivities/reactions require clarification and scientific safeguards.';
function authorized(staff,customerId){return staff?.role==='manager'&&typeof staff.id==='string'&&idPattern.test(staff.id)&&typeof customerId==='string'&&idPattern.test(customerId);}
function cleanValue(value){return typeof value==='string'&&value.trim().length>0&&value.length<=500&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value)&&redactContact(value)===value?value.trim():null;}
const revision=value=>Number.isSafeInteger(value)&&value>=0&&value<2147483647;
async function read(request){
 const reader=request.body?.getReader();if(!reader)return null;let length=0,raw='';const decoder=new TextDecoder();
 try{while(true){const {done,value}=await reader.read();if(done)break;length+=value.length;if(length>4096){await reader.cancel();return null;}raw+=decoder.decode(value,{stream:true});}return JSON.parse(raw+decoder.decode());}catch{return null;}finally{reader.releaseLock();}
}
async function owned(db,staff,customerId,key){return db.prepare('SELECT memory_key AS key,value,state,source,revision,updated_at FROM customer_memory WHERE customer_id=? AND staff_id=? AND memory_key=?').bind(customerId,staff.id,key).first();}
// Same owner scope as manual memory editing. This narrow read is for local
// safety review only: it neither grants cloud consent nor retrieves other keys.
export async function localRoutineSensitivitySnapshot(db,staff,customerId){
 if(!authorized(staff,customerId))return {error:403};
 const key='reported_sensitivities',row=await owned(db,staff,customerId,key);
 const scope='customer_id=? AND staff_id=? AND memory_key=?';
 const args=[customerId,staff.id,key];
 if(!row)return {value:null,sql:'NOT EXISTS(SELECT 1 FROM customer_memory WHERE '+scope+')',args};
 const value=row.state==='active'?cleanValue(row.value):null;
 if(row.source!=='user_reported'||!Number.isSafeInteger(row.revision)||row.revision<1||
  (row.state==='active'?value===null:row.state!=='deleted'||row.value!==''))return {error:503};
 return {value,sql:'EXISTS(SELECT 1 FROM customer_memory WHERE '+scope+' AND revision=? AND state=? AND source=? AND value=?)',
  args:[...args,row.revision,row.state,row.source,row.value]};
}
export async function handleCustomerMemory(request,env,staff,url){
 const match=url.pathname.match(/^\/v1\/customers\/([A-Za-z0-9_-]{1,80})\/memory(?:\/([a-z_]{1,40}))?$/);if(!match)return null;
 const [,customerId,key]=match;if(!authorized(staff,customerId))return json({error:'Forbidden'},403);
 if(key&&!customerMemoryKeys.includes(key))return json({error:'Unknown memory key'},400);
 if(!['GET','PUT','DELETE'].includes(request.method)||(request.method!=='GET'&&!key))return json({error:'Method not allowed'},405);
 try{
 const customer=await env.DB.prepare('SELECT id FROM customers WHERE id=?').bind(customerId).first();if(!customer)return json({error:'Customer not found'},404);
 if(request.method==='GET'){
 if(key){const row=await owned(env.DB,staff,customerId,key);return row?.state==='active'?json({memory:row,scientificVerified:false}):json({error:'Memory not found'},404);}
 const rows=await env.DB.prepare('SELECT memory_key AS key,value,state,source,revision,updated_at FROM customer_memory WHERE customer_id=? AND staff_id=? ORDER BY memory_key LIMIT 10').bind(customerId,staff.id).all();
 return json({memories:rows.results.filter(row=>row.state==='active'),deleted:rows.results.filter(row=>row.state==='deleted').map(({key,revision})=>({key,revision})),scientificVerified:false});
 }
 const input=await read(request),keys=request.method==='PUT'?['value','expectedRevision']:['expectedRevision'];
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length!==keys.length||Object.keys(input).some(k=>!keys.includes(k))||!revision(input.expectedRevision))return json({error:'Invalid memory update'},400);
 const expected=input.expectedRevision,deleted=request.method==='DELETE',value=deleted?'':cleanValue(input.value);
 if(!deleted&&value===null)return json({error:'Invalid user-reported memory; remove personal contact details'},400);
 const current=await owned(env.DB,staff,customerId,key);
 const replay=row=>row&&row.revision===expected+1&&row.state===(deleted?'deleted':'active')&&row.value===value;
 if(replay(current))return deleted?new Response(null,{status:204,headers:{'Cache-Control':'no-store'}}):json({key,revision:current.revision,source:'user_reported',idempotent:true});
 if(deleted&&(!current||current.state==='deleted'))return json({error:'Memory not found'},404);
 if((expected===0&&current)||(expected>0&&(!current||current.revision!==expected)))return json({error:'Memory revision conflict'},409);
 const state=deleted?'deleted':'active';
 const statement=expected===0?env.DB.prepare("INSERT OR IGNORE INTO customer_memory(customer_id,staff_id,memory_key,value,state) SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM customers WHERE id=?)").bind(customerId,staff.id,key,value,state,customerId):env.DB.prepare('UPDATE customer_memory SET value=?,state=?,revision=revision+1,updated_at=CURRENT_TIMESTAMP WHERE customer_id=? AND staff_id=? AND memory_key=? AND revision=?').bind(value,state,customerId,staff.id,key,expected);
 const result=await env.DB.batch([statement,env.DB.prepare('INSERT INTO audit_events(id,staff_id,action,entity_id) SELECT ?,?,?,? WHERE changes()=1').bind(crypto.randomUUID(),staff.id,deleted?'customer_memory_deleted':expected===0?'customer_memory_created':'customer_memory_corrected',customerId+':'+key)]);
 if(result[0].meta.changes!==1){const latest=await owned(env.DB,staff,customerId,key);if(replay(latest))return deleted?new Response(null,{status:204,headers:{'Cache-Control':'no-store'}}):json({key,revision:latest.revision,source:'user_reported',idempotent:true});return json({error:'Memory revision conflict'},409);}
 return deleted?new Response(null,{status:204,headers:{'Cache-Control':'no-store'}}):json({key,revision:expected+1,source:'user_reported',scientificVerified:false},expected===0?201:200);
 }catch{return json({error:'Memory storage unavailable; verify schema and retry safely'},503);}
}
async function memoryState(db,staff,customerId){
 if(!authorized(staff,customerId))return {error:403};
 const actor=await db.prepare('SELECT role,active FROM staff WHERE id=?').bind(staff.id).first();
 if(!actor||actor.role!=='manager'||actor.active!==1)return {error:403};
 const customer=await db.prepare("SELECT c.cloud_ai_consent,c.cloud_ai_consent_at,c.cosmetic_profile_json,(SELECT a.id FROM audit_events a WHERE a.entity_id=c.id AND a.action IN ('cloud_ai_consent_granted','cloud_ai_consent_revoked') ORDER BY a.rowid DESC LIMIT 1) AS consent_epoch FROM customers c WHERE c.id=?").bind(customerId).first();
 if(!customer)return {error:404};if(customer.cloud_ai_consent!==1)return {error:403};
 const rows=await db.prepare('SELECT memory_key AS key,value,state,source,revision FROM customer_memory WHERE customer_id=? AND staff_id=? ORDER BY memory_key LIMIT 10').bind(customerId,staff.id).all();
 if(rows.results.length>customerMemoryKeys.length||rows.results.some(row=>!customerMemoryKeys.includes(row.key)||!Number.isSafeInteger(row.revision)||row.revision<1||!['active','deleted'].includes(row.state)||row.source!=='user_reported'||(row.state==='active'?cleanValue(row.value)===null:row.value!=='')))return {error:503};
 const fingerprint=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify({customerId,staffId:staff.id,consentAt:customer.cloud_ai_consent_at??null,consentEpoch:customer.consent_epoch??null,profile:customer.cosmetic_profile_json??null,entries:rows.results})))),value=>value.toString(16).padStart(2,'0')).join('');
 return {entries:rows.results,fingerprint,consentEpoch:customer.consent_epoch??null,profile:customer.cosmetic_profile_json??null};
}
export async function verifyCustomerMemorySnapshot(db,staff,customerId,fingerprint){
 if(typeof fingerprint!=='string'||! /^[a-f0-9]{64}$/.test(fingerprint))return false;
 try{const current=await memoryState(db,staff,customerId);return !current.error&&current.fingerprint===fingerprint;}catch{return false;}
}
// Bind this condition to result persistence in the caller's D1 transaction.
// It binds current consent epoch, raw profile and every owned memory version/value.
export async function customerMemoryWriteCondition(db,staff,customerId,fingerprint){
 try{
 const state=await memoryState(db,staff,customerId);if(state.error||state.fingerprint!==fingerprint)return null;
 const clauses=["EXISTS(SELECT 1 FROM customers c WHERE c.id=? AND c.cloud_ai_consent=1 AND c.cosmetic_profile_json IS ? AND (SELECT a.id FROM audit_events a WHERE a.entity_id=c.id AND a.action IN ('cloud_ai_consent_granted','cloud_ai_consent_revoked') ORDER BY a.rowid DESC LIMIT 1) IS ?)","(SELECT COUNT(*) FROM customer_memory WHERE customer_id=? AND staff_id=?)=?"];
 const args=[customerId,state.profile,state.consentEpoch,customerId,staff.id,state.entries.length];
 for(const entry of state.entries){clauses.push('EXISTS(SELECT 1 FROM customer_memory WHERE customer_id=? AND staff_id=? AND memory_key=? AND revision=? AND value=? AND state=? AND source=?)');args.push(customerId,staff.id,entry.key,entry.revision,entry.value,entry.state,entry.source);}
 return {sql:clauses.join(' AND '),args};
 }catch{return null;}
}
const words=value=>new Set(normalizeArabicForRouting(value).toLowerCase().match(/[\p{L}\p{N}]{2,}/gu)??[]);
export async function retrieveCustomerMemory(db,staff,customerId,question,{embed,maxRecall=6}={}){
 if(customerId==null)return {memories:[],fingerprint:null,consentEpoch:null,instruction:sourceInstruction};
 if(typeof question!=='string'||!question.trim()||question.length>2000||!Number.isInteger(maxRecall)||maxRecall<3||maxRecall>9)return {error:400,memories:[]};
 try{
 const initial=await memoryState(db,staff,customerId);if(initial.error)return {error:initial.error,memories:[]};
 const records=initial.entries.filter(row=>row.state==='active').map(row=>({...row,value:redactContact(row.value)}));
 const query=words(redactContact(question));
 const ranked=records.map(record=>{const tokens=words(record.key.replaceAll('_',' ')+' '+labels[record.key]+' '+record.value);return {key:record.key,score:[...query].filter(token=>tokens.has(token)).length/Math.sqrt(tokens.size||1)};}).filter(row=>row.score>0).sort((a,b)=>b.score-a.score||a.key.localeCompare(b.key)).map(row=>row.key);
 const critical=['reported_sensitivities','reported_reactions','current_products'].filter(key=>records.some(row=>row.key===key));
 let order=ranked;
 if(typeof embed==='function'&&records.length){
 if(!await verifyCustomerMemorySnapshot(db,staff,customerId,initial.fingerprint))return {error:409,memories:[]};
 const result=await embed([redactContact(question),...records.map(record=>labels[record.key]+': '+record.value)]);
 if(!result||typeof result.model!=='string'||!result.model||!Array.isArray(result.vectors)||result.vectors.length!==records.length+1||result.vectors.some(vector=>cosine(result.vectors[0],vector)===null))return {error:503,memories:[]};
 const semantic=rankVectors(result.vectors[0],records.map((record,index)=>({id:record.key,model:result.model,vector:result.vectors[index+1]})),{model:result.model,limit:records.length}).map(row=>row.id);
 order=fuseRanks([ranked,semantic],records.length);
 }
 // Each key contains exactly the latest explicit value; previous corrections and tombstones are never candidates.
 const ids=[...new Set([...critical,...order])].slice(0,maxRecall),map=new Map(records.map(record=>[record.key,record]));
 const memories=ids.map(key=>{const row=map.get(key);return {key,value:row.value,revision:row.revision,source:'user_reported'};});
 if(!await verifyCustomerMemorySnapshot(db,staff,customerId,initial.fingerprint))return {error:409,memories:[]};
 return {memories,candidateCount:records.length,fingerprint:initial.fingerprint,consentEpoch:initial.consentEpoch,instruction:sourceInstruction};
 }catch{return {error:503,memories:[]};}
}
