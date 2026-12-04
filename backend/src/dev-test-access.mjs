import {testWindowCurrent,testWindowRecord} from './provider-test-window.mjs';
import {tokenHash} from './sessions.mjs';
const origin='https://integration-unified-v4-remedi-makeup-house-ai-beauty-advisor-v4.najeeb-htamy3w.workers.dev';
export const devTestStaff=id=>typeof id==='string'&&/^dev33-[a-f0-9-]{36}$/.test(id);
const json=(x,s=200)=>Response.json(x,{status:s,headers:{'Cache-Control':'no-store'}});
export async function handleDevTestAccess(request,env,staff,url,now=Date.now()){
 const enabled=env.DEV_TEST_ENABLED==='true'&&url.origin===origin&&now<Date.parse(env.DEV_TEST_UNTIL);
 if(url.pathname==='/v1/dev-test/provision'){
  if(!enabled||staff.id!=='test-manager'||staff.role!=='manager')return json({error:'Forbidden'},403);
  if(request.method!=='POST')return json({error:'Method not allowed'},405);
  const id='dev33-'+crypto.randomUUID(),token=Array.from(crypto.getRandomValues(new Uint8Array(32)),v=>v.toString(16).padStart(2,'0')).join('');
  const expiresAt=Math.min(now+8*3600000,Date.parse(env.DEV_TEST_UNTIL));
  await env.DB.batch([env.DB.prepare("INSERT INTO staff(id,role,active) VALUES(?,'manager',1)").bind(id),env.DB.prepare('INSERT INTO sessions(token_hash,staff_id,expires_at,started_at) VALUES(?,?,?,?)').bind(await tokenHash(token),id,expiresAt,now),env.DB.prepare("INSERT INTO audit_events(id,staff_id,action,entity_id) VALUES(?,?,'dev_test_provision',?)").bind(crypto.randomUUID(),staff.id,id)]);
  return json({token,expiresAt,staff:{id,role:'manager',username:'DEV TEST OWNER'}},201);
 }
 if(!devTestStaff(staff.id))return url.pathname==='/v1/dev-test/session'?json({error:'Not found'},404):null;
 if(!enabled)return json({error:'Development access expired or unavailable'},403);
 if(url.pathname==='/v1/dev-test/session'){
  if(request.method==='POST'){
   if(testWindowRecord.authority!=='OWNER_V3.5'||testWindowRecord.baselineOnly!==true||!testWindowRecord.generalStaffIds?.includes(staff.id)||!testWindowCurrent({...env,AI_RUNTIME_ORIGIN:url.origin},testWindowRecord,now))return json({error:'Outside authorized test window'},403);
   const token=request.headers.get('Authorization').slice(7),expiresAt=Math.min(Date.parse(env.DEV_TEST_UNTIL),Date.parse(testWindowRecord.expiresAt));
   const updated=await env.DB.prepare('UPDATE sessions SET expires_at=? WHERE token_hash=? AND staff_id=? AND revoked=0 AND expires_at>?').bind(expiresAt,await tokenHash(token),staff.id,now).run();
   return updated.meta.changes===1?json({expiresAt,renewed:true}):json({error:'Unauthorized'},401);
  }
  if(request.method!=='GET')return json({error:'Method not allowed'},405);
  const token=request.headers.get('Authorization').slice(7),row=await env.DB.prepare('SELECT expires_at FROM sessions WHERE token_hash=? AND staff_id=? AND revoked=0').bind(await tokenHash(token),staff.id).first();
  return row&&row.expires_at>now?json({token,expiresAt:row.expires_at,staff:{id:staff.id,role:'manager',username:'DEV TEST OWNER'}}):json({error:'Unauthorized'},401);
 }
 // Dedicated staff identity: no staff administration or existing customer data.
 if(/^\/v1\/(staff|outbox|images)(\/|$)/.test(url.pathname)||/^\/v1\/auth\//.test(url.pathname))return json({error:'Outside development account scope'},403);
 const owns=async id=>!!await env.DB.prepare("SELECT 1 AS ok FROM audit_events WHERE staff_id=? AND action='customer_create' AND entity_id=?").bind(staff.id,id).first();
 const customer=url.pathname.match(/^\/v1\/customers\/([A-Za-z0-9_-]+)/);
 if(customer&&!await owns(customer[1]))return json({error:'Customer not found'},404);
 if(url.pathname==='/v1/customers'&&request.method==='GET'){
  const phone=url.searchParams.get('phone');if(!phone||!/^\+?[0-9]{7,15}$/.test(phone))return json({error:'Exact phone required'},400);
  const rows=await env.DB.prepare("SELECT id,name FROM customers WHERE phone=? AND EXISTS(SELECT 1 FROM audit_events a WHERE a.entity_id=customers.id AND a.staff_id=? AND a.action='customer_create') LIMIT 20").bind(phone,staff.id).all();return json({customers:rows.results});
 }
 if(request.method!=='GET'&&/^\/v1\/(advisor|routines|ai-routines)/.test(url.pathname)){
  const text=await request.clone().text();if(text.length>8192)return json({error:'Too large'},413);
  let body;try{body=JSON.parse(text);}catch{return json({error:'Invalid JSON'},400);}
  if(body.customerId!=null&&!await owns(body.customerId))return json({error:'Customer not found'},404);
 }
 return null;
}
