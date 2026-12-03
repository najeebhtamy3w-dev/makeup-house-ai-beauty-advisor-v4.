import test from 'node:test';
import assert from 'node:assert/strict';
import {handleAdvisor} from '../src/advisor.mjs';
import worker from '../src/worker.mjs';
const staff={id:'s1',role:'employee'};
const env={AI_ENABLED:'true',AI_PROVIDER:'openrouter',OPENROUTER_API_KEY:'mock',OPENROUTER_MODEL:'mock',AI_REQUEST_RESERVE_MICRO:'1000'};
const req=(body)=>new Request('https://test/v1/advisor',{method:'POST',body:JSON.stringify(body)});
const structured=answer=>JSON.stringify({kind:'advice',answer,claims:[],limitations:[]});
const noFetch=async()=>{throw Error('unexpected upstream')};
test('anonymous advisor denied',async()=>assert.equal((await worker.fetch(req({question:'skin'}),{})).status,401));
test('disabled advisor fails closed',async()=>assert.equal((await handleAdvisor(req({question:'skin'}),{},staff,noFetch)).status,503));
test('invalid budget config fails closed',async()=>assert.equal((await handleAdvisor(req({question:'skin'}),{...env,AI_REQUEST_RESERVE_MICRO:'0'},staff,noFetch)).status,503));
test('invalid question denied',async()=>assert.equal((await handleAdvisor(req({question:''}),env,staff,noFetch)).status,400));
test('unverified product denied',async()=>assert.equal((await handleAdvisor(req({question:'skin',productIds:['p1']}),{...env,DB:{prepare(){return {bind(){return {first:async()=>null}}}}}},staff,noFetch)).status,400));
test('exhausted budget denies upstream',async()=>{
 let calls=0;
 const db={prepare(){return {bind(){return {}}}},batch:async()=>[{meta:{changes:0}},{meta:{changes:0}}]};
 assert.equal((await handleAdvisor(req({question:'skin'}),{...env,DB:db},staff,async()=>{calls++;})).status,429);
 assert.equal(calls,0);
});
test('mock successful request settles reported cost',async()=>{
 let batches=0;
 const db={prepare(sql){return {bind(...args){return {sql,args}}}},batch:async()=>{batches++;return [{meta:{changes:1}},{meta:{changes:1}}]}};
 const r=await handleAdvisor(req({question:'العناية بالبشرة'}),{...env,DB:db},staff,async()=>Response.json({choices:[{finish_reason:'stop',message:{content:structured('نصيحة تجريبية')}}],usage:{cost:0.0001},model:'mock'}));
 assert.equal(r.status,200);assert.equal(batches,3);assert.equal((await r.json()).answer,'نصيحة تجريبية');
});

test('foreign consultation denied before upstream',async()=>{
 const db={prepare(){return {bind(){return {first:async()=>null}}}}};
 assert.equal((await handleAdvisor(req({question:'متابعة',consultationId:'other'}),{...env,DB:db},staff,noFetch)).status,404);
});
test('null JSON rejected',async()=>assert.equal((await handleAdvisor(req(null),env,staff,noFetch)).status,400));
test('follow-up receives previous conversation',async()=>{
 let sent;
 const db={prepare(sql){return {bind(){return {first:async()=>({id:'c1'}),all:async()=>({results:[{role:'assistant',body:'هل التساقط مفاجئ؟'},{role:'user',body:'يتساقط شعري'}]})}}}},batch:async()=>[{meta:{changes:1}},{meta:{changes:1}}]};
 const response=await handleAdvisor(req({question:'مفاجئ',consultationId:'c1'}),{...env,DB:db},staff,async(u,options)=>{sent=JSON.parse(options.body);return Response.json({choices:[{finish_reason:'stop',message:{content:structured('متابعة تجريبية')}}],usage:{cost:0.0001}})});
 assert.equal(response.status,200);
 const context=JSON.parse(sent.messages[1].content);
 assert.equal(context.history[0].body,'يتساقط شعري');
 assert.equal(context.question,'مفاجئ');
});

test('stored product is revalidated before follow-up inference',async()=>{
 let checked;
 const db={prepare(sql){return {bind(...args){return {first:async()=>{if(sql.includes('FROM consultations'))return {id:'c1',product_ids_json:'["p1"]'};checked=args[0];return null;},all:async()=>({results:[]})}}}}};
 assert.equal((await handleAdvisor(req({question:'هل يناسبني؟',consultationId:'c1'}),{...env,DB:db},staff,noFetch)).status,400);
 assert.equal(checked,'p1');
});
test('explicit empty selection clears inherited context',async()=>{
 let sent,writes;
 const db={prepare(sql){return {bind(...args){return {sql,args,first:async()=>({id:'c1',product_ids_json:'["p1"]'}),all:async()=>({results:[]})}}}},batch:async rows=>{writes=rows;return rows.map(()=>({meta:{changes:1}}))}};
 const response=await handleAdvisor(req({question:'موضوع جديد',consultationId:'c1',productIds:[]}),{...env,DB:db},staff,async(u,o)=>{sent=JSON.parse(o.body);return Response.json({choices:[{finish_reason:'stop',message:{content:structured('متابعة')}}],usage:{cost:0.0001}})});
 assert.equal(response.status,200);assert.deepEqual(JSON.parse(sent.messages[1].content).products,[]);
 assert.equal(writes[0].args[0],'[]');
});
test('corrupt stored selection fails closed',async()=>{
 const db={prepare(){return {bind(){return {first:async()=>({id:'c1',product_ids_json:'null'})}}}}};
 assert.equal((await handleAdvisor(req({question:'متابعة',consultationId:'c1'}),{...env,DB:db},staff,noFetch)).status,503);
});

test('invalid upstream output is settled but never persisted',async()=>{
 let batches=0;const db={prepare(sql){return {bind(...args){return {sql,args}}}},batch:async rows=>{batches++;return rows.map(()=>({meta:{changes:1}}))}};
 const res=await handleAdvisor(req({question:'skin'}),{...env,DB:db},staff,async()=>Response.json({choices:[{finish_reason:'stop',message:{content:'unstructured'}}],usage:{cost:0.0001}}));
 assert.equal(res.status,502);assert.equal(batches,2);
});

test('linked customer without cloud consent never reaches provider or budget',async()=>{
 let calls=0;
 const db={prepare(sql){assert.match(sql,/FROM customers/);return {bind(){return {first:async()=>({cloud_ai_consent:0})}}}},batch:async()=>{assert.fail('unexpected budget reservation')}};
 const response=await handleAdvisor(req({question:'skin',customerId:'c1'}),{...env,DB:db},{id:'s1',role:'manager'},async()=>{calls++;});
 assert.equal(response.status,403);assert.equal(calls,0);
});
test('revocation before dispatch releases reservation and prevents provider call',async()=>{
 const {sqliteFixture}=await import('../test-support/sqlite.mjs');const {sqlite,DB}=sqliteFixture();let calls=0,reserved=false;
 sqlite.exec("INSERT INTO staff VALUES('s1','manager',1);INSERT INTO customers(id,name,phone,cloud_ai_consent) VALUES('c1','Synthetic','15550100000',1)");sqlite.prepare('INSERT INTO ai_budget(month,limit_micro) VALUES(?,1000000)').run(new Date().toISOString().slice(0,7));
 const db={...DB,batch:async rows=>{const results=await DB.batch(rows);if(!reserved){reserved=true;sqlite.exec("UPDATE customers SET cloud_ai_consent=0 WHERE id='c1'");}return results;}};
 const response=await handleAdvisor(req({question:'skin',customerId:'c1'}),{...env,DB:db},{id:'s1',role:'manager'},async()=>{calls++;});
 assert.equal(response.status,403);assert.equal(calls,0);assert.equal(sqlite.prepare('SELECT reserved FROM ai_budget').get().reserved,0);assert.equal(sqlite.prepare('SELECT actual_micro FROM ai_requests').get().actual_micro,0);
});

test('explicit topic reset isolates provider history and persists empty inherited selection',async()=>{
 let sent,writes;
 const db={prepare(sql){return {bind(...args){return {sql,args,first:async()=>({id:'c1',product_ids_json:'["p1"]'}),all:async()=>({results:[{role:'user',body:'يتساقط شعري'}]})}}}},batch:async rows=>{writes=rows;return rows.map(()=>({meta:{changes:1}}))}};
 const response=await handleAdvisor(req({question:'نشتي نتكلم عن البشرة',consultationId:'c1'}),{...env,DB:db},staff,async(u,o)=>{sent=JSON.parse(o.body);return Response.json({choices:[{finish_reason:'stop',message:{content:structured('متابعة')}}],usage:{cost:0.0001}})});
 assert.equal(response.status,200);const context=JSON.parse(sent.messages[1].content);assert.deepEqual(context.history,[]);assert.deepEqual(context.products,[]);assert.equal(writes[0].args[0],'[]');
});
