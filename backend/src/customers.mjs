const json=(x,status=200)=>new Response(JSON.stringify(x),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
export function validateCustomer(x){
 if(!x||typeof x!=='object'||Array.isArray(x)||Object.keys(x).some(k=>!['name','phone','contactConsent','profile'].includes(k)))return null;
 if(typeof x.name!=='string'||!x.name.trim()||x.name.length>150||typeof x.phone!=='string'||!/^\+?[0-9]{7,15}$/.test(x.phone)||typeof x.contactConsent!=='boolean')return null;
 const profile=x.profile??{};if(typeof profile!=='object'||Array.isArray(profile)||Object.keys(profile).some(k=>!['skin_type','hair_type','scalp_characteristics','goals','reported_sensitivities','reported_reactions','current_products','preferences'].includes(k)))return null;
 if(Object.values(profile).some(v=>typeof v!=='string'||v.length>500))return null;
 return {name:x.name.trim(),phone:x.phone,consent:x.contactConsent?1:0,profile:JSON.stringify(profile)};
}
async function read(request){const reader=request.body?.getReader();if(!reader)return null;let size=0,raw='';const d=new TextDecoder();try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>8192){await reader.cancel();return null;}raw+=d.decode(value,{stream:true});}return JSON.parse(raw+d.decode());}catch{return null;}finally{reader.releaseLock();}}
export async function handleCustomers(request,env,staff,url){
 const consentRoute=url.pathname.match(/^\/v1\/customers\/([A-Za-z0-9_-]{1,80})\/cloud-ai-consent$/);
 if(consentRoute){
 if(staff.role!=='manager')return json({error:'Forbidden'},403);
 if(request.method!=='PUT')return json({error:'Method not allowed'},405);
 const x=await read(request);
 if(!x||typeof x!=='object'||Array.isArray(x)||Object.keys(x).length!==1||typeof x.granted!=='boolean')return json({error:'Explicit consent decision required'},400);
 const id=consentRoute[1], granted=x.granted?1:0;
 const result=await env.DB.batch([
 env.DB.prepare('UPDATE customers SET cloud_ai_consent=?,cloud_ai_consent_at=CASE WHEN ?=1 THEN CURRENT_TIMESTAMP ELSE NULL END,updated_at=CURRENT_TIMESTAMP WHERE id=?').bind(granted,granted,id),
 env.DB.prepare('INSERT INTO audit_events(id,staff_id,action,entity_id) SELECT ?,?,?,? WHERE changes()=1').bind(crypto.randomUUID(),staff.id,granted?'cloud_ai_consent_granted':'cloud_ai_consent_revoked',id)]);
 return result[0].meta.changes===1?json({id,cloudAiConsent:x.granted}):json({error:'Not found'},404);
 }
 const m=url.pathname.match(/^\/v1\/customers(?:\/([A-Za-z0-9_-]{1,80}))?$/);if(!m)return null;
 if(staff.role!=='manager')return json({error:'Forbidden'},403);
 const id=m[1];
 if(id&&request.method==='GET'){const row=await env.DB.prepare('SELECT id,name,phone,contact_consent,consent_at,cloud_ai_consent,cloud_ai_consent_at,cosmetic_profile_json,updated_at FROM customers WHERE id=?').bind(id).first();return row?json({customer:row}):json({error:'Not found'},404);}
 if(!id&&request.method==='GET'){const q=url.searchParams.get('phone');if(!q||!/^\+?[0-9]{7,15}$/.test(q))return json({error:'Exact phone required'},400);const rows=await env.DB.prepare('SELECT id,name FROM customers WHERE phone=? LIMIT 20').bind(q).all();return json({customers:rows.results});}
 if((!id&&request.method==='POST')||(id&&request.method==='PUT')){
 const x=validateCustomer(await read(request));if(!x)return json({error:'Invalid customer'},400);
 const key=id??crypto.randomUUID();
 const statement=id?env.DB.prepare("UPDATE customers SET name=?,phone=?,contact_consent=?,consent_at=CASE WHEN ?=0 THEN NULL WHEN contact_consent=0 THEN CURRENT_TIMESTAMP ELSE consent_at END,cosmetic_profile_json=?,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(x.name,x.phone,x.consent,x.consent,x.profile,key):env.DB.prepare("INSERT INTO customers(id,name,phone,contact_consent,consent_at,cosmetic_profile_json) VALUES(?,?,?,?,CASE WHEN ?=1 THEN CURRENT_TIMESTAMP ELSE NULL END,?)").bind(key,x.name,x.phone,x.consent,x.consent,x.profile);
 const result=await env.DB.batch([statement,env.DB.prepare('INSERT INTO audit_events(id,staff_id,action,entity_id) SELECT ?,?,?,? WHERE changes()=1').bind(crypto.randomUUID(),staff.id,id?'customer_update':'customer_create',key)]);
 return result[0].meta.changes===1?json({id:key},id?200:201):json({error:'Not found'},404);
 }
 return json({error:'Method not allowed'},405);
}
