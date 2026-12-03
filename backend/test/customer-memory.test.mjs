import test from 'node:test';
import assert from 'node:assert/strict';
import {sqliteFixture} from '../test-support/sqlite.mjs';
import {handleCustomerMemory,retrieveCustomerMemory,verifyCustomerMemorySnapshot,customerMemoryKeys} from '../src/customer-memory.mjs';
const manager={id:'m',role:'manager'},other={id:'other',role:'manager'};
function fixture(){
 const {sqlite,DB}=sqliteFixture();sqlite.exec("INSERT INTO staff VALUES('m','manager',1),('other','manager',1),('e','employee',1);INSERT INTO customers(id,name,phone,cloud_ai_consent,cloud_ai_consent_at) VALUES('a','A','777123456',1,'2026-12-02 00:00:00'),('b','B','777123457',1,'2026-12-02 00:00:00');");
 const request=(customer='a',key='',method='GET',body,staff=manager,env={DB})=>{const url=new URL('https://test/v1/customers/'+customer+'/memory'+(key?'/'+key:''));return handleCustomerMemory(new Request(url,{method,...(body===undefined?{}:{body:JSON.stringify(body)})}),env,staff,url);};
 const save=(key,value,expectedRevision=0,customer='a',staff=manager)=>request(customer,key,'PUT',{value,expectedRevision},staff);
 return {sqlite,DB,request,save};
}
test('memory CRUD contract is curated, strict and rejects contact/financial/extra fields',async()=>{
 const {request,save}=fixture();assert.equal((await save('goals','ترطيب')).status,201);
 for(const body of [{value:'new',expectedRevision:1,cost:5},{value:'phone 777123456',expectedRevision:1},{value:'a@example.com',expectedRevision:1},{value:'',expectedRevision:1},{value:'x'.repeat(501),expectedRevision:1},{value:'new',expectedRevision:-1},{value:'new',expectedRevision:1.5}])assert.equal((await request('a','goals','PUT',body)).status,400);
 assert.equal((await save('diagnosis','medical fact')).status,400);assert.equal((await request('a','','PUT',{})).status,405);
 assert.equal(customerMemoryKeys.length,9);
});
test('creator and customer isolation holds for manual read/write and cloud recall',async()=>{
 const {save,request,DB}=fixture();await save('goals','ترطيب البشرة');await save('goals','تنعيم الشعر',0,'b');
 assert.equal((await request('a','goals','GET',undefined,other)).status,404);assert.deepEqual((await (await request('a','','GET',undefined,other)).json()).memories,[]);
 const a=await retrieveCustomerMemory(DB,manager,'a','ترطيب البشرة'),b=await retrieveCustomerMemory(DB,manager,'b','تنعيم الشعر');assert.deepEqual(a.memories.map(row=>row.value),['ترطيب البشرة']);assert.deepEqual(b.memories.map(row=>row.value),['تنعيم الشعر']);
 assert.deepEqual((await retrieveCustomerMemory(DB,other,'a','ترطيب البشرة')).memories,[]);
 assert.equal((await request('a','','GET',undefined,{id:'e',role:'employee'})).status,403);assert.equal((await retrieveCustomerMemory(DB,{id:'e',role:'employee'},'a','بشرة')).error,403);
});
test('explicit correction replaces older value and stale revisions cannot overwrite it',async()=>{
 const {save,request,DB,sqlite}=fixture();await save('skin_type','دهنية');assert.equal((await save('skin_type','جافة',1)).status,200);assert.equal((await save('skin_type','دهنية',1)).status,409);
 const memory=await retrieveCustomerMemory(DB,manager,'a','ما نوع البشرة؟');assert.equal(memory.memories[0].value,'جافة');assert.equal(memory.memories[0].revision,2);assert.equal(memory.memories[0].source,'user_reported');assert.ok(!JSON.stringify(memory).includes('دهنية'));
 assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM audit_events').get().n,2);assert.equal((await save('skin_type','جافة',1)).status,200);assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM audit_events').get().n,2);
 assert.equal((await (await request('a','skin_type')).json()).scientificVerified,false);
});
test('tombstone deletion erases value and invalidates prior context without repeated audit',async()=>{
 const {save,request,DB,sqlite}=fixture();await save('reported_sensitivities','Niacinamide');const before=await retrieveCustomerMemory(DB,manager,'a','ترطيب');
 assert.equal((await request('a','reported_sensitivities','DELETE',{expectedRevision:1})).status,204);assert.equal((await request('a','reported_sensitivities','DELETE',{expectedRevision:1})).status,204);
 const row=sqlite.prepare('SELECT value,state,revision FROM customer_memory').get();assert.deepEqual({...row},{value:'',state:'deleted',revision:2});assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM audit_events').get().n,2);
 assert.equal(await verifyCustomerMemorySnapshot(DB,manager,'a',before.fingerprint),false);assert.deepEqual((await retrieveCustomerMemory(DB,manager,'a','ترطيب')).memories,[]);assert.equal((await request('a','reported_sensitivities')).status,404);
 const list=await (await request()).json();assert.deepEqual(list.deleted,[{key:'reported_sensitivities',revision:2}]);assert.ok(!JSON.stringify(list).includes('Niacinamide'));
 assert.equal((await save('reported_sensitivities','Parfum',0)).status,409);assert.equal((await save('reported_sensitivities','Parfum',2)).status,200);
});
test('cloud consent defaults to deny; withdrawal does not prevent local deletion',async()=>{
 const {save,request,DB,sqlite}=fixture();await save('goals','ترطيب');const initial=await retrieveCustomerMemory(DB,manager,'a','ترطيب');sqlite.exec("UPDATE customers SET cloud_ai_consent=0 WHERE id='a'");
 assert.equal((await retrieveCustomerMemory(DB,manager,'a','ترطيب')).error,403);assert.equal(await verifyCustomerMemorySnapshot(DB,manager,'a',initial.fingerprint),false);
 assert.equal((await request('a','goals')).status,200);assert.equal((await request('a','goals','DELETE',{expectedRevision:1})).status,204);
});
test('consent audit epoch detects withdraw/regrant even with identical consent timestamp',async()=>{
 const {save,DB,sqlite}=fixture();await save('goals','ترطيب');const initial=await retrieveCustomerMemory(DB,manager,'a','ترطيب');
 sqlite.exec("INSERT INTO audit_events(id,staff_id,action,entity_id) VALUES('revoke','m','cloud_ai_consent_revoked','a'),('regrant','m','cloud_ai_consent_granted','a');");
 assert.equal(await verifyCustomerMemorySnapshot(DB,manager,'a',initial.fingerprint),false);const next=await retrieveCustomerMemory(DB,manager,'a','ترطيب');assert.equal(next.consentEpoch,'regrant');assert.notEqual(next.fingerprint,initial.fingerprint);
});
test('reported sensitivities, reactions and current products remain present without lexical match',async()=>{
 const {save,DB}=fixture();for(const [key,value] of [['reported_sensitivities','Parfum'],['reported_reactions','حرقان سابق'],['current_products','كريم لم تؤكد هويته']])await save(key,value);
 const result=await retrieveCustomerMemory(DB,manager,'a','مرحبا');assert.equal(result.memories.length,3);assert.ok(result.instruction.includes('not verified clinical facts'));
});
test('Arabic normalization and English key metadata rank current user-reported memory',async()=>{
 const {save,DB}=fixture();await save('goals','تَرطيب البشرة');assert.equal((await retrieveCustomerMemory(DB,manager,'a','ترطيب البشرة')).memories[0].key,'goals');assert.equal((await retrieveCustomerMemory(DB,manager,'a','goals')).memories[0].key,'goals');
});
test('optional embedding fuses semantic recall without an independent provider transport',async()=>{
 const {save,DB}=fixture();await save('preferences','منظف لطيف');let calls=0;
 const result=await retrieveCustomerMemory(DB,manager,'a','gentle washing',{embed:async texts=>{calls++;assert.equal(texts.length,2);assert.ok(!texts.join(' ').includes('777123456'));return {model:'synthetic',vectors:[[1,0],[1,0]]};}});
 assert.equal(calls,1);assert.equal(result.memories[0].key,'preferences');assert.ok(result.fingerprint.match(/^[a-f0-9]{64}$/));
});
test('invalid embedding output fails closed rather than silently claiming semantic success',async()=>{
 const {save,DB}=fixture();await save('goals','ترطيب');for(const output of [{model:'synthetic',vectors:[[1,0]]},{model:'synthetic',vectors:[[1,0],[NaN,0]]},{model:'',vectors:[[1,0],[1,0]]}])assert.equal((await retrieveCustomerMemory(DB,manager,'a','ترطيب',{embed:async()=>output})).error,503);
});
test('correction or deletion during embedding blocks returning stale memory',async()=>{
 for(const action of ['correct','delete']){const {save,request,DB}=fixture();await save('goals','قديم');const result=await retrieveCustomerMemory(DB,manager,'a','أهداف',{embed:async()=>{if(action==='correct')await save('goals','جديد',1);else await request('a','goals','DELETE',{expectedRevision:1});return {model:'synthetic',vectors:[[1,0],[1,0]]};}});assert.equal(result.error,409);assert.deepEqual(result.memories,[]);}
});
test('withdraw/regrant during embedding blocks returning old authorization snapshot',async()=>{
 const {save,DB,sqlite}=fixture();await save('goals','ترطيب');const result=await retrieveCustomerMemory(DB,manager,'a','ترطيب',{embed:async()=>{sqlite.exec("INSERT INTO audit_events(id,staff_id,action,entity_id) VALUES('revoke','m','cloud_ai_consent_revoked','a'),('regrant','m','cloud_ai_consent_granted','a');");return {model:'synthetic',vectors:[[1,0],[1,0]]};}});assert.equal(result.error,409);assert.deepEqual(result.memories,[]);
});
test('revocation before embedding prevents embedding callback execution',async()=>{
 const {save,DB,sqlite}=fixture();await save('goals','ترطيب');let reads=0,calls=0;
 const db={...DB,prepare(sql){if(sql.startsWith('SELECT c.cloud_ai_consent')&&++reads===2)sqlite.exec("UPDATE customers SET cloud_ai_consent=0 WHERE id='a'");return DB.prepare(sql);}};
 assert.equal((await retrieveCustomerMemory(db,manager,'a','ترطيب',{embed:async()=>{calls++;return {};}})).error,409);assert.equal(calls,0);
});
test('audit failure rolls back create, correction and deletion',async()=>{
 const {save,request,sqlite}=fixture();sqlite.exec("CREATE TRIGGER fail_memory BEFORE INSERT ON audit_events BEGIN SELECT RAISE(ABORT,'test');END");assert.equal((await save('goals','ترطيب')).status,503);assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM customer_memory').get().n,0);
 sqlite.exec('DROP TRIGGER fail_memory');await save('goals','ترطيب');sqlite.exec("CREATE TRIGGER fail_memory BEFORE INSERT ON audit_events BEGIN SELECT RAISE(ABORT,'test');END");assert.equal((await save('goals','تصحيح',1)).status,503);assert.equal((await request('a','goals','DELETE',{expectedRevision:1})).status,503);assert.equal(sqlite.prepare('SELECT value FROM customer_memory').get().value,'ترطيب');
});
test('unrelated memory correction also invalidates context fingerprint',async()=>{const {save,DB}=fixture();await save('goals','ترطيب');const before=await retrieveCustomerMemory(DB,manager,'a','ترطيب');await save('hair_type','مجعد');assert.equal(await verifyCustomerMemorySnapshot(DB,manager,'a',before.fingerprint),false);});
test('corrupt stored contact text and missing migration fail closed',async()=>{
 const {save,request,DB,sqlite}=fixture();await save('goals','ترطيب');sqlite.exec("UPDATE customer_memory SET value='777123456'");assert.equal((await retrieveCustomerMemory(DB,manager,'a','ترطيب')).error,503);sqlite.exec('DROP TABLE customer_memory');assert.equal((await request()).status,503);assert.equal((await retrieveCustomerMemory(DB,manager,'a','ترطيب')).error,503);
});
test('schema prevents unsupported keys, invalid state and retained deleted content',()=>{const {sqlite}=fixture();for(const sql of ["INSERT INTO customer_memory VALUES('a','m','diagnosis','x','active','user_reported',1,'now')","INSERT INTO customer_memory VALUES('a','m','goals','old','deleted','user_reported',1,'now')","INSERT INTO customer_memory VALUES('a','m','goals','x','active','generated_fact',1,'now')"])assert.throws(()=>sqlite.exec(sql));});
test('anonymous consultation needs no memory lookup and invalid recall inputs are rejected',async()=>{assert.deepEqual((await retrieveCustomerMemory(null,{role:'employee'},null,'question')).memories,[]);const {DB}=fixture();assert.equal((await retrieveCustomerMemory(DB,manager,'a','',{maxRecall:6})).error,400);assert.equal((await retrieveCustomerMemory(DB,manager,'a','ترطيب',{maxRecall:2})).error,400);});

// Public integration seams: authenticated Worker CRUD and main advisor/tool loop.
import worker from '../src/worker.mjs';
import {tokenHash} from '../src/sessions.mjs';
import {handleAdvisor} from '../src/advisor.mjs';
import {availableSemanticTools,executeSemanticTool} from '../src/semantic-tools.mjs';
const advisorRequest=body=>new Request('https://test/v1/advisor',{method:'POST',body:JSON.stringify(body)});
const advice=answer=>JSON.stringify({kind:'advice',answer,claims:[],limitations:[]});
function advisorEnvironment(DB,extra={}){return {DB,AI_ENABLED:'true',AI_PROVIDER:'openrouter',OPENROUTER_API_KEY:'synthetic',OPENROUTER_MODEL:'synthetic',AI_REQUEST_RESERVE_MICRO:'1000',AI_CUSTOMER_MEMORY_ENABLED:'true',...extra};}
function fund(sqlite){sqlite.prepare('INSERT INTO ai_budget(month,limit_micro) VALUES(?,1000000)').run(new Date().toISOString().slice(0,7));}
test('Worker exposes creator-scoped memory CRUD with real session authentication',async()=>{
 const {sqlite,DB}=fixture();const token='e'.repeat(64);sqlite.prepare('INSERT INTO sessions(token_hash,staff_id,expires_at) VALUES(?,?,?)').run(await tokenHash(token),'m',Date.now()+60000);
 const request=(method,path,body,headers={Authorization:'Bearer '+token})=>worker.fetch(new Request('https://test'+path,{method,headers,...(body===undefined?{}:{body:JSON.stringify(body)})}),{DB});
 assert.equal((await request('PUT','/v1/customers/a/memory/goals',{value:'ترطيب البشرة',expectedRevision:0})).status,201);
 const detail=await request('GET','/v1/customers/a/memory/goals');assert.equal(detail.status,200);assert.equal((await detail.json()).memory.value,'ترطيب البشرة');
 assert.equal((await request('GET','/v1/customers/a/memory/goals',undefined,{})).status,401);
 assert.equal((await request('DELETE','/v1/customers/a/memory/goals',{expectedRevision:1})).status,204);
});
test('main advisor actually supplies corrected memory across independent consultations',async()=>{
 const {sqlite,DB,save}=fixture();fund(sqlite);await save('goals','ترطيب البشرة');const inputs=[];
 const fetcher=async(_,options)=>{inputs.push(JSON.parse(JSON.parse(options.body).messages[1].content));return Response.json({choices:[{finish_reason:'stop',message:{content:advice('نصيحة عامة')}}],usage:{cost:0.00001}});};
 const first=await handleAdvisor(advisorRequest({question:'ترطيب البشرة',customerId:'a'}),advisorEnvironment(DB),manager,fetcher);assert.equal(first.status,200);const firstId=(await first.json()).consultationId;
 await save('goals','تهدئة البشرة',1);
 const second=await handleAdvisor(advisorRequest({question:'تهدئة البشرة',customerId:'a'}),advisorEnvironment(DB),manager,fetcher);assert.equal(second.status,200);assert.notEqual((await second.json()).consultationId,firstId);
 assert.equal(inputs[0].persistentCustomerMemory.records[0].value,'ترطيب البشرة');assert.equal(inputs[1].persistentCustomerMemory.records[0].value,'تهدئة البشرة');assert.ok(!JSON.stringify(inputs[1]).includes('ترطيب البشرة'));assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM consultations').get().n,2);
});
test('memory-reported sensitivity participates in deterministic main advisor safety',async()=>{
 const {sqlite,DB,save}=fixture();fund(sqlite);await save('reported_sensitivities','Parfum');sqlite.exec("INSERT INTO products(id,name,ingredients_json,review_status) VALUES('p','Product','[\"Parfum\"]','verified')");
 const result=await handleAdvisor(advisorRequest({question:'هل يناسبني؟',customerId:'a',productIds:['p']}),advisorEnvironment(DB),manager,async()=>Response.json({choices:[{finish_reason:'stop',message:{content:advice('استخدم المنتج')}}],usage:{cost:0.00001}}));assert.equal(result.status,200);const body=await result.json();assert.equal(body.kind,'clarification');assert.ok(!body.answer.includes('استخدم المنتج'));
});
test('memory retrieval tool is opt-in, bound to current customer snapshot and actually executed',async()=>{
 const {sqlite,DB,save}=fixture();fund(sqlite);await save('preferences','منظف لطيف');const memory=await retrieveCustomerMemory(DB,manager,'a','منظف');
 assert.ok(!availableSemanticTools({AI_CUSTOMER_MEMORY_ENABLED:'true'}).some(tool=>tool.function.name==='retrieve_customer_memory'));
 const tool={id:'recall',type:'function',function:{name:'retrieve_customer_memory',arguments:'{"query":"منظف"}'}};
 await assert.rejects(executeSemanticTool(DB,tool,{staff:manager,customerId:'a',memoryFingerprint:memory.fingerprint}),/Invalid customer memory scope/);
 await assert.rejects(executeSemanticTool(DB,{...tool,function:{...tool.function,arguments:'{"query":"منظف","customerId":"b"}'}},{staff:manager,customerId:'a',memoryEnabled:true,memoryFingerprint:memory.fingerprint}),/Invalid customer memory scope/);
 const requests=[];const fetcher=async(_,options)=>{requests.push(JSON.parse(options.body));return Response.json({usage:{cost:0.00001},choices:[requests.length===1?{finish_reason:'tool_calls',message:{tool_calls:[tool]}}:{finish_reason:'stop',message:{content:advice('نصيحة عامة')}}]});};
 const result=await handleAdvisor(advisorRequest({question:'اختر منظفًا',customerId:'a'}),advisorEnvironment(DB,{AI_AGENT_TOOLS_ENABLED:'true'}),manager,fetcher);assert.equal(result.status,200);assert.equal(requests.length,2);assert.ok(requests[0].tools.some(tool=>tool.function.name==='retrieve_customer_memory'));
 const recalled=JSON.parse(requests[1].messages.at(-1).content);assert.equal(recalled.memories[0].value,'منظف لطيف');assert.equal(recalled.fingerprint,undefined);assert.equal(recalled.consentEpoch,undefined);
});
test('main advisor suppresses a reply after memory deletion or consent ABA during inference',async()=>{
 for(const action of ['delete','consentABA']){const {sqlite,DB,save,request}=fixture();fund(sqlite);await save('goals','ترطيب');
 const result=await handleAdvisor(advisorRequest({question:'ترطيب',customerId:'a'}),advisorEnvironment(DB),manager,async()=>{if(action==='delete')await request('a','goals','DELETE',{expectedRevision:1});else sqlite.exec("INSERT INTO audit_events(id,staff_id,action,entity_id) VALUES('revoke','m','cloud_ai_consent_revoked','a'),('grant','m','cloud_ai_consent_granted','a')");return Response.json({choices:[{finish_reason:'stop',message:{content:advice('رد يجب حجبه')}}],usage:{cost:0.00001}});});
 assert.equal(result.status,409);assert.equal((await result.json()).answer,undefined);assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM messages').get().n,0);assert.equal(sqlite.prepare('SELECT spent FROM ai_budget').get().spent,10);
 }
});
test('transactional memory guard prevents result persistence if memory changes immediately before write',async()=>{
 const {sqlite,DB,save,request}=fixture();fund(sqlite);await save('goals','ترطيب');let batches=0;
 const guarded={...DB,batch:async statements=>{batches++;if(batches===3)await request('a','goals','DELETE',{expectedRevision:1});return DB.batch(statements);}};
 const result=await handleAdvisor(advisorRequest({question:'ترطيب',customerId:'a'}),advisorEnvironment(guarded),manager,async()=>Response.json({choices:[{finish_reason:'stop',message:{content:advice('رد يجب حجبه')}}],usage:{cost:0.00001}}));assert.equal(result.status,409);assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM consultations').get().n,0);assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM messages').get().n,0);
});
test('main advisor fails before provider/budget when opt-in memory schema is unavailable',async()=>{
 const {sqlite,DB}=fixture();fund(sqlite);sqlite.exec('DROP TABLE customer_memory');let calls=0;const response=await handleAdvisor(advisorRequest({question:'ترطيب',customerId:'a'}),advisorEnvironment(DB),manager,async()=>{calls++;throw Error('not allowed');});assert.equal(response.status,503);assert.equal(calls,0);assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM ai_requests').get().n,0);
});
test('main advisor semantic memory embedding uses the existing reservation and accounting',async()=>{
 const {sqlite,DB,save}=fixture();fund(sqlite);await save('preferences','منظف لطيف');const calls=[];
 const fetcher=async(url,options)=>{const body=JSON.parse(options.body);calls.push({url,body});if(url.endsWith('/embeddings'))return Response.json({model:'synthetic-embedding',data:body.input.map((text,index)=>({index,embedding:[1,0]})),usage:{cost:0.000001}});return Response.json({choices:[{finish_reason:'stop',message:{content:advice('نصيحة عامة')}}],usage:{cost:0.00001}});};
 const result=await handleAdvisor(advisorRequest({question:'gentle washing',customerId:'a'}),advisorEnvironment(DB,{AI_EMBEDDINGS_ENABLED:'true',OPENROUTER_EMBEDDING_MODEL:'synthetic-embedding',AI_EMBEDDING_RESERVE_MICRO:'100'}),manager,fetcher);assert.equal(result.status,200);assert.equal(calls.length,2);assert.ok(calls[0].url.endsWith('/embeddings'));const context=JSON.parse(calls[1].body.messages[1].content);assert.equal(context.persistentCustomerMemory.records[0].value,'منظف لطيف');assert.equal(sqlite.prepare('SELECT spent,reserved FROM ai_budget').get().spent,11);assert.equal(sqlite.prepare('SELECT spent,reserved FROM ai_budget').get().reserved,0);
});
test('memory authorization rechecks current active manager role',async()=>{const {save,DB,sqlite}=fixture();await save('goals','ترطيب');const initial=await retrieveCustomerMemory(DB,manager,'a','ترطيب');sqlite.exec("UPDATE staff SET active=0 WHERE id='m'");assert.equal((await retrieveCustomerMemory(DB,manager,'a','ترطيب')).error,403);assert.equal(await verifyCustomerMemorySnapshot(DB,manager,'a',initial.fingerprint),false);});
