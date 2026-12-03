import test from 'node:test';
import assert from 'node:assert/strict';
import {sqliteFixture} from '../test-support/sqlite.mjs';
import {handleRoutines} from '../src/routines.mjs';

function fixture(){
 const {sqlite,DB}=sqliteFixture();
 sqlite.exec(`INSERT INTO staff VALUES('m','manager',1),('other','manager',1);
 INSERT INTO customers(id,name,phone,cloud_ai_consent) VALUES('a','Synthetic','000000000',1),('b','Other','111111111',1);
 INSERT INTO consultations(id,staff_id,customer_id,product_ids_json) VALUES('own','m','a','["p"]'),('wrong','other','a','["p"]'),('foreign','m','b','["p"]');
 INSERT INTO products(id,name,review_status,ingredients_json) VALUES('p','مرطب','verified','["Glycerin"]'),('q','آخر','verified','[]');`);
 const plan={title:'مسودة راجعها المدير',period:'morning',steps:[{productId:'p',productRevision:1,instructions:'راجع بيانات الملصق',frequency:'يحدد مع المختص'}],notes:'مراجعة بشرية، ليس اعتمادًا',expectedRevision:0};
 const request=(id,conversation,body=plan,db=DB)=>{
  const url=new URL('https://test/v1/customers/a/routines/'+id+'?advisorConsultationId='+conversation);
  return handleRoutines(new Request(url,{method:'PUT',body:JSON.stringify(body)}),{DB:db},{id:'m',role:'manager'},url);
 };
 return {sqlite,DB,plan,request};
}
test('human-reviewed preview is saved through manual draft plus owned consultation, selected revision and consent',async()=>{
 const f=fixture();try{
  assert.equal((await f.request('x','wrong')).status,404);
  assert.equal((await f.request('x','foreign')).status,404);
  assert.equal((await f.request('x','own',{...f.plan,steps:[{...f.plan.steps[0],productId:'q'}]})).status,409);
  assert.equal((await f.request('x','own')).status,201);
  assert.equal((await f.request('x','own')).status,200);
  const row=f.sqlite.prepare("SELECT origin,status FROM routines WHERE id='x'").get();
  assert.equal(row.status,'draft');assert.equal(row.origin,'manual_draft');
  f.sqlite.exec("UPDATE customers SET cloud_ai_consent=0 WHERE id='a'");
  assert.equal((await f.request('y','own')).status,403);
 }finally{f.sqlite.close();}
});
test('client revocation during the reviewed draft transaction prevents draft, links and audit',async()=>{
 const f=fixture();try{
  let changed=false;
  const racing={...f.DB,batch:async statements=>{changed=true;f.sqlite.exec("UPDATE customers SET cloud_ai_consent=0 WHERE id='a'");return f.DB.batch(statements);}};
  assert.equal((await f.request('x','own',f.plan,racing)).status,409);
  assert.equal(changed,true);
  for(const table of ['routines','routine_products','audit_events'])assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM '+table).get().n,0);
 }finally{f.sqlite.close();}
});
