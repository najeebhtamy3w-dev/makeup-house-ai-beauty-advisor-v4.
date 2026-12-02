import test from 'node:test';
import assert from 'node:assert/strict';
import {sqliteFixture} from '../test-support/sqlite.mjs';
import {localAvailability,validateBatch,inventoryDate} from '../src/inventory.mjs';
import {tokenHash} from '../src/sessions.mjs';
import worker from '../src/worker.mjs';
const good={label:'LOT-1',quantity:10,expiryDate:'2027-12-31',productRevision:1,expectedRevision:0};
async function fixture(){
 const {sqlite,DB}=sqliteFixture();sqlite.exec("INSERT INTO staff VALUES('m','manager',1),('e','employee',1); INSERT INTO products(id,name,review_status) VALUES('p','Product','verified'),('draft','Draft','draft');");
 for(const [staff,token] of [['m','a'.repeat(64)],['e','b'.repeat(64)]])sqlite.prepare('INSERT INTO sessions(token_hash,staff_id,expires_at) VALUES(?,?,?)').run(await tokenHash(token),staff,Date.now()+100000);
 const request=async(path,method='GET',body,staff='m')=>worker.fetch(new Request('https://test/v1/products/'+path,{method,headers:{Authorization:'Bearer '+(staff==='m'?'a':'b').repeat(64),'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})}),{DB});
 return {sqlite,DB,request};
}
test('validation excludes financial and extra fields, invalid dates and fractional counts',()=>{
 assert.ok(validateBatch(good));assert.ok(validateBatch({...good,expiryDate:null,quantity:0}));
 for(const change of [{cost:1},{quantity:-1},{quantity:1.2},{quantity:1000001},{quantity:'10'},{expiryDate:'2026-02-30'},{expiryDate:'2026-2-01'},{expiryDate:'invalid'},{label:' '},{expectedRevision:-1},{productRevision:0}])assert.equal(validateBatch({...good,...change}),null);
});
test('public, employee writes, draft visibility and methods enforce permissions',async()=>{
 const {request,DB}=await fixture();assert.equal((await worker.fetch(new Request('https://test/v1/products/p/availability'),{DB})).status,401);
 assert.equal((await request('p/batches/one','PUT',good,'e')).status,403);assert.equal((await request('p/batches','GET',undefined,'e')).status,403);
 assert.equal((await request('draft/availability','GET',undefined,'e')).status,404);assert.equal((await request('p/availability','POST',{})).status,405);
});
test('availability excludes expired, unknown-date and stale product revision batches',async()=>{
 const {sqlite,DB}=await fixture();const insert=sqlite.prepare("INSERT INTO inventory_batches(id,product_id,label,quantity,expires_on,product_revision,updated_by) VALUES(?,'p',?,?,?,?, 'm')");
 for(const row of [['valid','valid',4,'2026-12-03',1],['today','today',2,'2026-12-02',1],['expired','expired',9,'2026-12-01',1],['unknown','unknown',3,null,1],['stale','stale',8,'2027-01-01',2]])insert.run(...row);
 const result=await localAvailability(DB,'p','employee','2026-12-02');assert.equal(result.status,'available');assert.equal(result.availableQuantity,6);assert.equal(result.expiredQuantity,9);assert.equal(result.unknownExpiryQuantity,3);assert.equal(result.staleQuantity,8);assert.equal(result.nearestExpiry,'2026-12-02');
 sqlite.exec("UPDATE products SET revision=3 WHERE id='p'");assert.equal((await localAvailability(DB,'p','employee','2026-12-02')).status,'unknown');
});
test('no inventory is unknown; recorded zero and expired-only inventory are unavailable',async()=>{
 const {request,DB}=await fixture();assert.equal((await localAvailability(DB,'p')).status,'unknown');
 assert.equal((await request('p/batches/one','PUT',{...good,quantity:0})).status,201);assert.equal((await localAvailability(DB,'p')).status,'unavailable');
 await request('p/batches/one','PUT',{...good,expectedRevision:1,quantity:2,expiryDate:'2020-01-01'});assert.equal((await localAvailability(DB,'p')).status,'unavailable');
});
test('create/update are revision protected, idempotent and audited exactly once',async()=>{
 const {sqlite,request}=await fixture();assert.equal((await request('p/batches/one','PUT',good)).status,201);
 const replay=await request('p/batches/one','PUT',good);assert.equal(replay.status,200);assert.equal((await replay.json()).idempotent,true);
 assert.equal((await request('p/batches/two','PUT',good)).status,409);
 const update={...good,quantity:7,expectedRevision:1};assert.equal((await request('p/batches/one','PUT',update)).status,200);assert.equal((await request('p/batches/one','PUT',update)).status,200);
 assert.equal((await request('p/batches/one','PUT',{...update,quantity:8})).status,409);
 assert.equal(sqlite.prepare('SELECT quantity,revision FROM inventory_batches').get().quantity,7);assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM audit_events').get().n,2);
});
test('product revision changes cannot silently reuse old counts',async()=>{
 const {sqlite,request}=await fixture();sqlite.exec("UPDATE products SET revision=2 WHERE id='p'");assert.equal((await request('p/batches/one','PUT',good)).status,409);assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM inventory_batches').get().n,0);
});
test('audit failure rolls back inventory write',async()=>{
 const {sqlite,request}=await fixture();sqlite.exec("CREATE TRIGGER fail_audit BEFORE INSERT ON audit_events BEGIN SELECT RAISE(ABORT,'test'); END");assert.equal((await request('p/batches/one','PUT',good)).status,503);assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM inventory_batches').get().n,0);
});
test('migration constraints reject invalid direct database writes',async()=>{
 const {sqlite}=await fixture();const insert=sqlite.prepare("INSERT INTO inventory_batches(id,product_id,label,quantity,expires_on,product_revision,updated_by) VALUES('x','p','x',?,?,1,'m')");
 for(const [quantity,date] of [[1.5,'2027-01-01'],[1,'2026-02-30'],[1,'wrong'],[-1,null]])assert.throws(()=>insert.run(quantity,date));
});
test('missing migration fails closed without pretending zero stock',async()=>{
 const {sqlite,request}=await fixture();sqlite.exec('DROP TABLE inventory_batches');assert.equal((await request('p/availability')).status,503);
});
test('batch listing returns bounded pages without skipping or duplicating entries',async()=>{
 const {sqlite,request}=await fixture();const insert=sqlite.prepare("INSERT INTO inventory_batches(id,product_id,label,quantity,expires_on,product_revision,updated_by) VALUES(?,'p',?,0,NULL,1,'m')");for(let i=0;i<102;i++)insert.run('b'+i,'lot'+i);
 const page=await (await request('p/batches')).json();assert.equal(page.batches.length,100);assert.ok(page.nextCursor);const last=await (await request('p/batches?before='+page.nextCursor)).json();assert.equal(last.batches.length,2);assert.equal(new Set([...page.batches,...last.batches].map(b=>b.id)).size,102);
});

test('expiry cutoff follows Aden business date at local midnight',()=>{assert.equal(inventoryDate(new Date('2026-12-02T20:59:59Z')),'2026-12-02');assert.equal(inventoryDate(new Date('2026-12-02T21:00:00Z')),'2026-12-03');});
