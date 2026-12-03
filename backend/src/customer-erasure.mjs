import {authenticate} from './auth.mjs';
import {tokenHash} from './sessions.mjs';
import {validPassword,verifyPassword} from './password-crypto.mjs';
const WINDOW_MS=15*60*1000,ATTEMPTS=5;
const json=(body,status=200,headers={})=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store',...headers}});
const required=['customers','staff','sessions','auth_credentials','auth_rate_limits','audit_events','consultations','messages','routines','routine_products','outbox'];
const ownedTables=new Set(['customers','consultations','messages','routines','routine_products','outbox','customer_memory','ai_routine_proposals']);
// Public product/ingredient knowledge and its vectors are not customer data. The
// embedding-cache module explicitly excludes customer/conversation vectors.
// Aggregate AI accounting, deidentified audit metadata, backups and external
// provider/WhatsApp copies cannot be claimed erased by this local transaction.
export const customerErasureResiduals=Object.freeze(['public_product_knowledge_and_embeddings','aggregate_ai_accounting','deidentified_security_audit_metadata','historical_backups_and_sqlite_pages','external_provider_and_whatsapp_copies']);
async function read(request){
 const reader=request.body?.getReader();if(!reader)return null;let size=0,raw='';const decoder=new TextDecoder();
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>4096){await reader.cancel();return null;}raw+=decoder.decode(value,{stream:true});}return JSON.parse(raw+decoder.decode());}catch{return null;}finally{reader.releaseLock();}
}
async function rate(db,staffId,now){
 const hash=await tokenHash('customer-erasure-rate-v1:'+staffId),bucket=Math.floor(now/WINDOW_MS);
 await db.prepare('DELETE FROM auth_rate_limits WHERE bucket_key=? AND expires_at<?').bind(hash,now).run();
 const result=await db.prepare('INSERT INTO auth_rate_limits(bucket_key,bucket,attempts,expires_at) VALUES(?,?,1,?) ON CONFLICT(bucket_key,bucket) DO UPDATE SET attempts=attempts+1 WHERE attempts<?').bind(hash,bucket,(bucket+1)*WINDOW_MS,ATTEMPTS).run();
 return result.meta.changes===1;
}
async function schema(db){
 const enabled=await db.prepare('PRAGMA foreign_keys').first();if(enabled?.foreign_keys!==1)throw Error('Foreign-key enforcement required');
 const rows=await db.prepare("SELECT name,sql FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all(),tables=new Set(rows.results.map(row=>row.name));
 if(required.some(table=>!tables.has(table)))throw Error('Required customer schema unavailable');
 const scopedVision=tables.has('vision_session_images');
 if(scopedVision){
 const expected=[['vision_proposals','CASCADE'],['vision_session_images','SET NULL']];
 for(const [table,action] of expected){
  const keys=await db.prepare('PRAGMA foreign_key_list('+table+')').all();
  if(!keys.results.some(key=>key.table==='consultations'&&key.from==='consultation_id'&&key.on_delete===action))throw Error('Unsupported vision ownership schema');
 }
 }
 const parents='customers|consultations|messages|routines|routine_products|outbox|customer_memory|ai_routine_proposals|vision_proposals|vision_session_images';
 for(const row of rows.results){
 if(ownedTables.has(row.name)||(scopedVision&&['vision_proposals','vision_session_images'].includes(row.name)))continue;
 // An unrecognized new customer dependency must be explicitly supported before
 // claiming erasure. Do not guess ownership or flush unrelated global tables.
 if(new RegExp('\\bREFERENCES\\s+["`\\[]?(?:'+parents+')\\b','i').test(row.sql??'')||/\b(?:customer_id|consultation_id|routine_id)\b/i.test(row.sql??''))throw Error('Unsupported customer dependency');
 }
 return tables;
}
function countSpecs(tables){
 const specs=[
 ['consultations','SELECT COUNT(*) FROM consultations WHERE customer_id=?'],
 ['messages','SELECT COUNT(*) FROM messages WHERE consultation_id IN (SELECT id FROM consultations WHERE customer_id=?)'],
 ['routines','SELECT COUNT(*) FROM routines WHERE customer_id=?'],
 ['routineProducts','SELECT COUNT(*) FROM routine_products WHERE routine_id IN (SELECT id FROM routines WHERE customer_id=?)'],
 ['outbox','SELECT COUNT(*) FROM outbox WHERE customer_id=?']];
 if(tables.has('customer_memory'))specs.push(['customerMemory','SELECT COUNT(*) FROM customer_memory WHERE customer_id=?']);
 if(tables.has('ai_routine_proposals'))specs.push(['aiRoutineProposals','SELECT COUNT(*) FROM ai_routine_proposals WHERE customer_id=?']);
 if(tables.has('vision_session_images')){
 specs.push(['visionProposals','SELECT COUNT(*) FROM vision_proposals WHERE consultation_id IN (SELECT id FROM consultations WHERE customer_id=?)']);
 specs.push(['visionAssetScopes','SELECT COUNT(*) FROM vision_session_images WHERE consultation_id IN (SELECT id FROM consultations WHERE customer_id=?)']);
 }
 return specs;
}
async function snapshot(db,customerId,tables){
 const customer=await db.prepare('SELECT * FROM customers WHERE id=?').bind(customerId).first();if(!customer)return null;
 if(Object.keys(customer).some(key=>! /^[A-Za-z_][A-Za-z0-9_]*$/.test(key)||!(customer[key]===null||['string','number'].includes(typeof customer[key]))))throw Error('Unsupported customer snapshot');
 const specs=countSpecs(tables),counts=await db.prepare('SELECT '+specs.map(([key,sql])=>'('+sql+') AS '+key).join(',')).bind(...specs.map(()=>customerId)).first();
 if(!counts||Object.values(counts).some(value=>!Number.isSafeInteger(value)||value<0))throw Error('Invalid customer counts');
 const cross=await db.prepare('SELECT COUNT(*) AS n FROM outbox o JOIN routines r ON r.id=o.routine_id WHERE r.customer_id=? AND o.customer_id<>?').bind(customerId,customerId).first();
 const raw=JSON.stringify({customer:Object.keys(customer).sort().map(key=>[key,customer[key]]),counts,optional:[tables.has('customer_memory'),tables.has('ai_routine_proposals')],crossRoutineReferences:cross?.n??0});
 return {customer,counts,specs,cross:cross?.n??0,hash:await tokenHash('customer-erasure-snapshot-v1:'+raw)};
}
function customerCondition(customer,alias='c'){
 const keys=Object.keys(customer).sort();return {sql:keys.map(key=>alias+'."'+key+'" IS ?').join(' AND '),args:keys.map(key=>customer[key])};
}
function auditDeidentification(db,customerId,tables,guard,args){
 const conditions=["(action IN ('customer_create','customer_update','cloud_ai_consent_granted','cloud_ai_consent_revoked') AND entity_id=?)","(action IN ('routine_draft_created','routine_draft_updated') AND entity_id IN (SELECT id FROM routines WHERE customer_id=?))","(action IN ('outbox_created','outbox_approved','outbox_opened','outbox_sent_confirmed','outbox_cancelled') AND entity_id IN (SELECT id FROM outbox WHERE customer_id=?))"],values=[customerId,customerId,customerId];
 if(tables.has('customer_memory')){conditions.push("(action IN ('customer_memory_created','customer_memory_corrected','customer_memory_deleted') AND entity_id IN (SELECT customer_id||':'||memory_key FROM customer_memory WHERE customer_id=?))");values.push(customerId);}
 if(tables.has('ai_routine_proposals')){conditions.push("(action IN ('ai_routine_generated','ai_routine_deleted') AND entity_id IN (SELECT id FROM ai_routine_proposals WHERE customer_id=?))");values.push(customerId);}
 if(tables.has('vision_session_images')){conditions.push("(action='vision_proposal_created' AND entity_id IN (SELECT id FROM vision_proposals WHERE consultation_id IN (SELECT id FROM consultations WHERE customer_id=?)))");values.push(customerId);}
 return db.prepare('UPDATE audit_events SET entity_id=NULL WHERE ('+conditions.join(' OR ')+') AND '+guard).bind(...values,...args);
}
export async function handleCustomerErasure(request,env,staff,url,clock=Date.now){
 const match=url.pathname.match(/^\/v1\/customers\/([A-Za-z0-9_-]{1,80})(\/erasure-preview)?$/);if(!match)return null;
 const [,customerId,preview]=match;
 if((preview&&request.method!=='GET')||(!preview&&request.method!=='DELETE'))return null;
 if(staff?.role!=='manager')return json({error:'Forbidden'},403);
 try{
 const now=clock(),authenticated=await authenticate(request,env.DB,now);
 if(!authenticated||authenticated.id!==staff.id||authenticated.role!=='manager')return json({error:'Unauthorized'},401);
 if(!preview&&!await rate(env.DB,staff.id,now))return json({error:'Too many erasure verification attempts'},429,{'Retry-After':String(Math.ceil((WINDOW_MS-now%WINDOW_MS)/1000))});
 const tables=await schema(env.DB),current=await snapshot(env.DB,customerId,tables);if(!current)return json({error:'Customer not found'},404);
 if(current.cross>0)return json({error:'Customer erasure blocked by cross-customer routine reference'},409);
 if(preview)return json({expectedSnapshot:current.hash,expectedUpdatedAt:current.customer.updated_at,counts:current.counts,permanentDeletion:true,requiresManagerPassword:true,residuals:customerErasureResiduals});
 const input=await read(request);
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length!==3||Object.keys(input).some(key=>!['confirmed','managerPassword','expectedSnapshot'].includes(key))||input.confirmed!==true||!validPassword(input.managerPassword)||typeof input.expectedSnapshot!=='string'||! /^[a-f0-9]{64}$/.test(input.expectedSnapshot))return json({error:'Explicit confirmation, current manager password and erasure snapshot required'},400);
 if(input.expectedSnapshot!==current.hash)return json({error:'Customer snapshot changed; review erasure again'},409);
 const actor=await env.DB.prepare('SELECT a.*,s.role,s.active FROM auth_credentials a JOIN staff s ON s.id=a.staff_id WHERE a.staff_id=?').bind(staff.id).first();
 const valid=await verifyPassword(input.managerPassword,actor);if(!actor||!valid||actor.active!==1||actor.role!=='manager')return json({error:'Step-up authentication failed'},401);
 const token=request.headers.get('Authorization')?.match(/^Bearer ([A-Za-z0-9_-]{43,128})$/)?.[1];if(!token)return json({error:'Unauthorized'},401);
 const customerGuard=customerCondition(current.customer),writeNow=clock();
 const checks=["EXISTS(SELECT 1 FROM staff s JOIN auth_credentials a ON a.staff_id=s.id WHERE s.id=? AND s.role='manager' AND s.active=1 AND a.revision=? AND a.password_hash=? AND a.password_salt=? AND a.algorithm=?)","EXISTS(SELECT 1 FROM sessions WHERE token_hash=? AND staff_id=? AND revoked=0 AND expires_at>?)",'EXISTS(SELECT 1 FROM customers c WHERE '+customerGuard.sql+')'];
 const checkArgs=[staff.id,actor.revision,actor.password_hash,actor.password_salt,actor.algorithm,await tokenHash(token),staff.id,writeNow,...customerGuard.args];
 for(const [key,sql] of current.specs){checks.push('('+sql+')=?');checkArgs.push(customerId,current.counts[key]);}
 checks.push('(SELECT COUNT(*) FROM outbox o JOIN routines r ON r.id=o.routine_id WHERE r.customer_id=? AND o.customer_id<>?)=0');checkArgs.push(customerId,customerId);
 const erasureId=crypto.randomUUID(),receiptGuard="EXISTS(SELECT 1 FROM audit_events WHERE id=? AND staff_id=? AND action='customer_data_erased' AND entity_id=?)",receiptArgs=[erasureId,staff.id,erasureId];
 const statements=[env.DB.prepare("INSERT INTO audit_events(id,staff_id,action,entity_id) SELECT ?,?,'customer_data_erased',? WHERE "+checks.join(' AND ')).bind(erasureId,staff.id,erasureId,...checkArgs),auditDeidentification(env.DB,customerId,tables,receiptGuard,receiptArgs)];
 const remove=(table,where,args)=>statements.push(env.DB.prepare('DELETE FROM '+table+' WHERE '+where+' AND '+receiptGuard).bind(...args,...receiptArgs));
 remove('outbox','customer_id=?',[customerId]);
 remove('routine_products','routine_id IN (SELECT id FROM routines WHERE customer_id=?)',[customerId]);
 remove('routines','customer_id=?',[customerId]);
 remove('messages','consultation_id IN (SELECT id FROM consultations WHERE customer_id=?)',[customerId]);
 remove('consultations','customer_id=?',[customerId]);
 if(tables.has('customer_memory'))remove('customer_memory','customer_id=?',[customerId]);
 if(tables.has('ai_routine_proposals'))remove('ai_routine_proposals','customer_id=?',[customerId]);
 remove('customers','id=?',[customerId]);
 const result=await env.DB.batch(statements);
 if(result[0].meta.changes!==1||result.at(-1).meta.changes!==1)return json({error:'Erasure authorization or customer snapshot changed'},409);
 return json({deleted:true,erasureId,removed:current.counts,residuals:customerErasureResiduals});
 }catch(error){return json({error:error?.message==='AUTH_KDF_BUSY'?'Authentication busy; retry shortly':'Customer erasure unavailable; no partial deletion is accepted'},503,{'Retry-After':'2'});}
}
