import test from 'node:test';
import assert from 'node:assert/strict';
import {sqliteFixture} from '../test-support/sqlite.mjs';
import {handleCustomerErasure} from '../src/customer-erasure.mjs';
import {hashPassword,randomHex} from '../src/password-crypto.mjs';
import {tokenHash} from '../src/sessions.mjs';
async function fixture(){
 const {sqlite,DB}=sqliteFixture();sqlite.exec("PRAGMA foreign_keys=ON; INSERT INTO staff VALUES('m','manager',1),('e','employee',1); INSERT INTO customers(id,name,phone) VALUES('a','Private A','777123456'),('b','Private B','777654321'); INSERT INTO consultations(id,customer_id,staff_id) VALUES('ca','a','m'),('cb','b','m'); INSERT INTO messages(id,consultation_id,role,body) VALUES('ma','ca','user','private'),('mb','cb','user','other'); INSERT INTO routines(id,customer_id,staff_id,plan_json) VALUES('ra','a','m','{}'); INSERT INTO outbox(id,customer_id,routine_id,body) VALUES('oa','a','ra','private'); INSERT INTO customer_memory(customer_id,staff_id,memory_key,value) VALUES('a','m','goals','private');");
 const now=Date.now(),pass=randomHex(),token=randomHex(),derived=await hashPassword(pass);sqlite.prepare('INSERT INTO auth_credentials(staff_id,username,password_hash,password_salt,algorithm,write_nonce) VALUES(?,?,?,?,?,?)').run('m','owner',derived.password_hash,derived.password_salt,derived.algorithm,'test');sqlite.prepare('INSERT INTO sessions(token_hash,staff_id,expires_at) VALUES(?,?,?)').run(await tokenHash(token),'m',now+60000);
 const call=(method='GET',body,staff={id:'m',role:'manager'},db=DB)=>{const url=new URL('https://test/v1/customers/a'+(method==='GET'?'/erasure-preview':''));return handleCustomerErasure(new Request(url,{method,headers:{Authorization:'Bearer '+token},...(body?{body:JSON.stringify(body)}:{})}),{DB:db},staff,url,()=>now);};
 const body=async()=>({confirmed:true,managerPassword:pass,expectedSnapshot:(await (await call()).json()).expectedSnapshot});return {sqlite,DB,call,body};
}
test('erasure requires manager and exposes only bounded snapshot metadata',async()=>{const f=await fixture();assert.equal((await f.call('GET',undefined,{id:'e',role:'employee'})).status,403);const response=await f.call();assert.equal(response.status,200);const data=await response.json();assert.match(data.expectedSnapshot,/^[a-f0-9]{64}$/);assert.ok(!JSON.stringify(data).includes('777123456'));});
test('confirmed step-up erases linked data and preserves other customers',async()=>{const f=await fixture();assert.equal((await f.call('DELETE',await f.body())).status,200);for(const table of ['routines','outbox','customer_memory'])assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM '+table).get().n,0);assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM customers WHERE id='a'").get().n,0);assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM customers WHERE id='b'").get().n,1);assert.equal(f.sqlite.prepare("SELECT body FROM messages WHERE id='mb'").get().body,'other');});
test('wrong password and stale snapshot do not delete data',async()=>{const f=await fixture(),body=await f.body();assert.equal((await f.call('DELETE',{...body,managerPassword:randomHex()})).status,401);f.sqlite.exec("UPDATE customers SET name='Changed' WHERE id='a'");assert.equal((await f.call('DELETE',body)).status,409);assert.ok(f.sqlite.prepare("SELECT id FROM customers WHERE id='a'").get());});
test('audit failure rolls back every deletion',async()=>{const f=await fixture(),body=await f.body();f.sqlite.exec("CREATE TRIGGER reject_erasure BEFORE INSERT ON audit_events WHEN NEW.action='customer_data_erased' BEGIN SELECT RAISE(ABORT,'test'); END");assert.equal((await f.call('DELETE',body)).status,503);assert.ok(f.sqlite.prepare("SELECT id FROM customers WHERE id='a'").get());assert.ok(f.sqlite.prepare("SELECT id FROM outbox WHERE id='oa'").get());});
test('cross-customer routine reference blocks erasure without harming either customer',async()=>{const f=await fixture();f.sqlite.exec("INSERT INTO outbox(id,customer_id,routine_id,body) VALUES('foreign','b','ra','other')");assert.equal((await f.call()).status,409);assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM customers').get().n,2);});
test('rate limit blocks repeated password guessing',async()=>{const f=await fixture(),body=await f.body();for(let i=0;i<5;i++)assert.equal((await f.call('DELETE',{...body,managerPassword:randomHex()})).status,401);assert.equal((await f.call('DELETE',body)).status,429);});
test('customer mutation immediately before transaction prevents stale deletion',async()=>{const f=await fixture(),body=await f.body();const db={...f.DB,batch:async statements=>{f.sqlite.exec("UPDATE customers SET cosmetic_profile_json='{\"goals\":\"changed\"}' WHERE id='a'");return f.DB.batch(statements);}};assert.equal((await f.call('DELETE',body,undefined,db)).status,409);assert.ok(f.sqlite.prepare("SELECT id FROM customers WHERE id='a'").get());assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM audit_events WHERE action='customer_data_erased'").get().n,0);});
test('session revoked immediately before transaction cannot authorize erasure',async()=>{const f=await fixture(),body=await f.body();const db={...f.DB,batch:async statements=>{f.sqlite.exec('UPDATE sessions SET revoked=1');return f.DB.batch(statements);}};assert.equal((await f.call('DELETE',body,undefined,db)).status,409);assert.ok(f.sqlite.prepare("SELECT id FROM customers WHERE id='a'").get());});

test('erasure removes only scoped vision results and leaves detached asset tombstones',async()=>{
 const f=await fixture();
 f.sqlite.exec(`INSERT INTO products(id,name) VALUES('p','Synthetic catalog');
 INSERT INTO product_images(id,product_id,object_key) VALUES('ia','p','products/p/ia'),('ib','p','products/p/ib');
 INSERT INTO ai_budget(month,limit_micro) VALUES('2026-12',100000);
 INSERT INTO ai_requests(id,staff_id,month,reserved_micro,status) VALUES('bill-a','m','2026-12',1,'settled'),('bill-b','m','2026-12',1,'settled');
 INSERT INTO vision_proposals(id,product_id,product_revision,staff_id,ai_request_id,images_json,status,consultation_id) VALUES
 ('vision-a','p',1,'m','bill-a','[]','failed','ca'),('vision-b','p',1,'m','bill-b','[]','failed','cb');
 INSERT INTO vision_session_images VALUES('ia','ca'),('ib','cb');
 INSERT INTO audit_events(id,staff_id,action,entity_id) VALUES('audit-a','m','vision_proposal_created','vision-a');`);
 assert.equal((await (await f.call()).json()).counts.visionProposals,1);
 assert.equal((await f.call('DELETE',await f.body())).status,200);
 assert.deepEqual(f.sqlite.prepare('SELECT id FROM vision_proposals').all().map(r=>r.id),['vision-b']);
 assert.equal(f.sqlite.prepare("SELECT consultation_id FROM vision_session_images WHERE image_id='ia'").get().consultation_id,null);
 assert.equal(f.sqlite.prepare("SELECT consultation_id FROM vision_session_images WHERE image_id='ib'").get().consultation_id,'cb');
 assert.equal(f.sqlite.prepare("SELECT entity_id FROM audit_events WHERE id='audit-a'").get().entity_id,null);
});
