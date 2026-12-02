import test from 'node:test';
import assert from 'node:assert/strict';
import {sqliteFixture} from '../test-support/sqlite.mjs';
import {handleOutbox} from '../src/outbox.mjs';
function fixture(){
 const {sqlite,DB}=sqliteFixture();sqlite.exec("INSERT INTO staff VALUES('m','manager',1);INSERT INTO customers(id,name,phone,contact_consent) VALUES('c','Customer','+967712345678',1),('no','No consent','+967712345679',0);");
 const call=async(method,id,body,role='manager')=>{const url=new URL('https://test/v1/outbox'+(id?'/'+id:''));return handleOutbox(new Request(url,{method,...(body===undefined?{}:{body:JSON.stringify(body)})}),{DB},{id:'m',role},url);};return {sqlite,DB,call};
}
const draft={customerId:'c',body:'متابعة تجميلية بعد الاستخدام',dueAt:null};
test('manager manual draft is idempotent and contact consent is independent of cloud consent',async()=>{
 const {sqlite,call}=fixture();assert.equal((await call('PUT','message',draft)).status,201);assert.equal((await call('PUT','message',draft)).status,200);assert.equal(sqlite.prepare('SELECT count(*) n FROM outbox').get().n,1);assert.equal(sqlite.prepare('SELECT count(*) n FROM audit_events').get().n,1);
 assert.equal((await call('PUT','message',{...draft,body:'Changed'})).status,409);assert.equal((await call('PUT','blocked',{...draft,customerId:'no'})).status,403);
});
test('employee cannot read, create or mutate contact messages',async()=>{const {call}=fixture();for(const method of ['GET','PUT','POST'])assert.equal((await call(method,method==='GET'?null:'id',method==='GET'?undefined:method==='PUT'?draft:{action:'open'},'employee')).status,403);});
test('approval opens exact recipient, reopening is safe, send remains manually confirmed',async()=>{
 const {sqlite,call}=fixture();await call('PUT','message',draft);assert.equal((await call('POST','message',{action:'open'})).status,409);await call('POST','message',{action:'approve'});assert.equal((await call('POST','message',{action:'approve'})).status,200);
 const opened=await (await call('POST','message',{action:'open'})).json();assert.equal(opened.recipient.phone,'+967712345678');assert.equal(opened.link,'https://wa.me/967712345678?text='+encodeURIComponent(draft.body));assert.equal(opened.manualSendRequired,true);assert.equal(sqlite.prepare('SELECT status FROM outbox').get().status,'opened');
 assert.equal((await call('POST','message',{action:'open'})).status,200);assert.equal(sqlite.prepare('SELECT count(*) n FROM audit_events').get().n,3);
 await call('POST','message',{action:'confirmSent'});assert.equal((await call('POST','message',{action:'confirmSent'})).status,200);assert.equal(sqlite.prepare('SELECT status FROM outbox').get().status,'sent_confirmed');assert.equal((await call('POST','message',{action:'open'})).status,409);
});
test('withdrawal hides messages and prevents opening, cancellation still works',async()=>{
 const {sqlite,call}=fixture();await call('PUT','message',draft);await call('POST','message',{action:'approve'});sqlite.exec("UPDATE customers SET contact_consent=0 WHERE id='c'");assert.equal((await call('POST','message',{action:'open'})).status,403);assert.deepEqual((await (await call('GET')).json()).messages,[]);assert.equal((await call('POST','message',{action:'cancel'})).status,200);
});
test('scheduled messages stay hidden and cannot be opened early',async()=>{const {call}=fixture();await call('PUT','message',{...draft,dueAt:'2099-01-01T00:00:00.000Z'});await call('POST','message',{action:'approve'});assert.deepEqual((await (await call('GET')).json()).messages,[]);assert.equal((await call('POST','message',{action:'open'})).status,409);});
test('invalid dates, extra fields, local phone and financial fields are rejected',async()=>{
 const {sqlite,call}=fixture();for(const body of [{...draft,dueAt:'2026-02-30T00:00:00.000Z'},{...draft,cost:10},{...draft,body:''}])assert.equal((await call('PUT','message',body)).status,400);
 sqlite.exec("UPDATE customers SET phone='777123456' WHERE id='c'");assert.equal((await call('PUT','message',draft)).status,400);
});
test('failure of audit rolls back message creation and status transition',async()=>{
 const {sqlite,call}=fixture();sqlite.exec("CREATE TRIGGER fail_audit BEFORE INSERT ON audit_events BEGIN SELECT RAISE(ABORT,'test');END");await assert.rejects(call('PUT','message',draft));assert.equal(sqlite.prepare('SELECT count(*) n FROM outbox').get().n,0);
 sqlite.exec('DROP TRIGGER fail_audit');await call('PUT','message',draft);sqlite.exec("CREATE TRIGGER fail_audit BEFORE INSERT ON audit_events BEGIN SELECT RAISE(ABORT,'test');END");await assert.rejects(call('POST','message',{action:'approve'}));assert.equal(sqlite.prepare('SELECT status FROM outbox').get().status,'pending');
});

test('recipient change while opening suppresses link rather than opening the wrong phone',async()=>{const {sqlite,call}=fixture();await call('PUT','message',draft);await call('POST','message',{action:'approve'});sqlite.exec("CREATE TRIGGER change_phone BEFORE UPDATE OF status ON outbox BEGIN UPDATE customers SET phone='+967712345699' WHERE id='c';END");const result=await call('POST','message',{action:'open'});assert.equal(result.status,409);assert.equal((await result.json()).link,undefined);});

test('manager can page scheduled messages while default list remains due-only',async()=>{const {sqlite,DB}=fixture();const insert=sqlite.prepare("INSERT INTO outbox(id,customer_id,body,due_at) VALUES(?,'c','follow up','2099-01-01 00:00:00')");for(let i=0;i<102;i++)insert.run('m'+i);const read=async query=>{const url=new URL('https://test/v1/outbox'+query);return handleOutbox(new Request(url),{DB},{id:'m',role:'manager'},url);};const first=await (await read('?includeScheduled=1')).json();assert.equal(first.messages.length,100);const last=await (await read('?includeScheduled=1&before='+first.nextCursor)).json();assert.equal(last.messages.length,2);assert.equal((await read('?before=-1')).status,400);});
test('invalid stored schedule does not produce a WhatsApp link',async()=>{const {sqlite,call}=fixture();await call('PUT','message',draft);await call('POST','message',{action:'approve'});sqlite.exec("UPDATE outbox SET due_at='invalid'");assert.equal((await call('POST','message',{action:'open'})).status,409);});
