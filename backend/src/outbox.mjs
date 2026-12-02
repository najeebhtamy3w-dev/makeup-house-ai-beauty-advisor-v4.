import {whatsappLink,nextOutboxStatus} from './whatsapp.mjs';
const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
async function read(request){
 const reader=request.body?.getReader();if(!reader)return null;
 let size=0,raw='';const decoder=new TextDecoder();
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>8192){await reader.cancel();return null;}raw+=decoder.decode(value,{stream:true});}return JSON.parse(raw+decoder.decode());}catch{return null;}finally{reader.releaseLock();}
}
export async function handleOutbox(request,env,staff,url){
 const match=url.pathname.match(/^\/v1\/outbox(?:\/([A-Za-z0-9_-]{1,80}))?$/);if(!match)return null;
 if(staff.role!=='manager')return json({error:'Forbidden'},403);
 const id=match[1];
 if(!id&&request.method==='GET'){
 const cursor=url.searchParams.get('before');if(cursor!==null&&!/^[1-9][0-9]{0,14}$/.test(cursor))return json({error:'Invalid cursor'},400);
 const rows=await env.DB.prepare("SELECT o.rowid AS cursor,o.id,o.customer_id,o.body,o.status,o.due_at,c.name,c.phone FROM outbox o JOIN customers c ON c.id=o.customer_id WHERE c.contact_consent=1 AND o.status IN ('pending','approved','opened') AND (o.due_at IS NULL OR o.due_at<=CURRENT_TIMESTAMP OR ?=1) AND o.rowid<? ORDER BY o.rowid DESC LIMIT 100").bind(url.searchParams.get('includeScheduled')==='1'?1:0,cursor===null?Number.MAX_SAFE_INTEGER:Number(cursor)).all();
 return json({messages:rows.results.map(({cursor,...row})=>row),nextCursor:rows.results.length===100?String(rows.results.at(-1).cursor):null});
 }
 if(!id||!['PUT','POST'].includes(request.method))return json({error:'Method not allowed'},405);
 const input=await read(request);
 if(request.method==='PUT'){
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length!==3||Object.keys(input).some(k=>!['customerId','body','dueAt'].includes(k))||typeof input.customerId!=='string'||! /^[A-Za-z0-9_-]{1,80}$/.test(input.customerId)||typeof input.body!=='string'||!input.body.trim()||input.body.length>2000)return json({error:'Invalid message'},400);
 let due=null;if(input.dueAt!==null){if(typeof input.dueAt!=='string'||input.dueAt.length!==24||!Number.isFinite(Date.parse(input.dueAt))||new Date(input.dueAt).toISOString()!==input.dueAt)return json({error:'Invalid due date'},400);due=input.dueAt.replace('T',' ').slice(0,19);}
 const customer=await env.DB.prepare('SELECT id,phone,contact_consent FROM customers WHERE id=?').bind(input.customerId).first();
 if(!customer)return json({error:'Customer not found'},404);
 if(customer.contact_consent!==1)return json({error:'Contact consent required'},403);
 try{whatsappLink(customer.phone,input.body);}catch{return json({error:'International customer phone required'},400);}
 const body=input.body.trim();
 const result=await env.DB.batch([
 env.DB.prepare("INSERT INTO outbox(id,customer_id,body,due_at) SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM customers WHERE id=? AND contact_consent=1 AND phone=?) AND NOT EXISTS(SELECT 1 FROM outbox WHERE id=?)").bind(id,customer.id,body,due,customer.id,customer.phone,id),
 env.DB.prepare("INSERT INTO audit_events(id,staff_id,action,entity_id) SELECT ?,?,'outbox_created',? WHERE changes()=1").bind(crypto.randomUUID(),staff.id,id)]);
 if(result[0].meta.changes!==1){
 const existing=await env.DB.prepare('SELECT o.customer_id,o.body,o.due_at FROM outbox o JOIN customers c ON c.id=o.customer_id WHERE o.id=? AND c.contact_consent=1').bind(id).first();
 if(existing&&existing.customer_id===customer.id&&existing.body===body&&existing.due_at===due)return json({id,idempotent:true});
 return json({error:'Message or consent conflict'},409);
 }
 return json({id,status:'pending'},201);
 }
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length!==1||!['approve','open','confirmSent','cancel'].includes(input.action))return json({error:'Invalid action'},400);
 const row=await env.DB.prepare('SELECT o.*,c.phone,c.name,c.contact_consent FROM outbox o JOIN customers c ON c.id=o.customer_id WHERE o.id=?').bind(id).first();
 if(!row)return json({error:'Not found'},404);
 const action=input.action,reopen=row.status==='opened'&&action==='open';
 if(row.contact_consent!==1&&action!=='cancel')return json({error:'Contact consent required'},403);
 if(({approve:'approved',confirmSent:'sent_confirmed',cancel:'cancelled'})[action]===row.status)return json({status:row.status,idempotent:true});
 let next;try{next=reopen?'opened':nextOutboxStatus(row.status,action,staff.role,row.contact_consent===1);}catch{return json({error:'Transition denied'},409);}
 if(action==='open'&&row.due_at!==null){
 const date=typeof row.due_at==='string'&&/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(row.due_at)?new Date(row.due_at.replace(' ','T')+'Z'):null;
 if(!date||!Number.isFinite(date.getTime())||date.toISOString().replace('T',' ').slice(0,19)!==row.due_at)return json({error:'Invalid stored due date'},409);
 if(date.getTime()>Date.now())return json({error:'Message is not due'},409);
 }
 let link;if(action==='open')try{link=whatsappLink(row.phone,row.body);}catch{return json({error:'International customer phone required'},400);}
 if(!reopen){
 const result=await env.DB.batch([
 env.DB.prepare("UPDATE outbox SET status=? WHERE id=? AND status=? AND body=? AND EXISTS(SELECT 1 FROM customers WHERE id=outbox.customer_id AND (?='cancel' OR (contact_consent=1 AND phone=?)))").bind(next,id,row.status,row.body,action,row.phone),
 env.DB.prepare('INSERT INTO audit_events(id,staff_id,action,entity_id) SELECT ?,?,?,? WHERE changes()=1').bind(crypto.randomUUID(),staff.id,'outbox_'+next,id)]);
 if(result[0].meta.changes!==1)return json({error:'Message or consent conflict'},409);
 }
 if(action==='open'){
 const current=await env.DB.prepare("SELECT c.id,c.name,c.phone FROM customers c JOIN outbox o ON o.customer_id=c.id WHERE o.id=? AND o.status='opened' AND o.body=? AND c.contact_consent=1 AND c.phone=?").bind(id,row.body,row.phone).first();
 if(!current)return json({error:'Message or consent changed'},409);
 return json({status:next,link,recipient:current,manualSendRequired:true});
 }
 return json({status:next});
}
