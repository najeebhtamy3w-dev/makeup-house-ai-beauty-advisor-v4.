import test from 'node:test';
import assert from 'node:assert/strict';
import {sqliteFixture} from '../test-support/sqlite.mjs';
import {handleAIRoutines,validateAIRoutineResult} from '../src/ai-routines.mjs';
const profile={skin_type:'dry',hair_type:'normal',goals:'hydration',reported_sensitivities:'none reported',current_products:'none'};
const input={requestId:'r1',period:'morning',productIds:['p']};
const result={kind:'routine',title:'Proposed morning routine',period:'morning',steps:[{productId:'p',productRevision:1,instructions:'Review label then apply as directed',frequency:'According to reviewed label',evidenceIds:[]}],questions:[],warnings:['Human review required'],limitations:['Compatibility is not established'],claims:[]};
function fixture(){
 const {sqlite,DB}=sqliteFixture();sqlite.exec("INSERT INTO staff VALUES('m','manager',1),('other','manager',1),('e','employee',1); INSERT INTO products(id,name,review_status,ingredients_json) VALUES('p','Verified','verified','[\"Glycerin\"]'),('q','Other','verified','[\"Glycerin\"]'),('draft','Draft','draft','[]');");
 const insert=sqlite.prepare("INSERT INTO customers(id,name,phone,cloud_ai_consent,cloud_ai_consent_at,cosmetic_profile_json) VALUES(?,?,?,1,'consent-v1',?)");insert.run('a','PERSONAL NAME','777123456',JSON.stringify(profile));insert.run('b','OTHER NAME','777654321',JSON.stringify(profile));sqlite.prepare('INSERT INTO ai_budget(month,limit_micro,spent,reserved) VALUES(?,1000000,0,0)').run(new Date().toISOString().slice(0,7));
 const env={DB,AI_ENABLED:'true',AI_ROUTINE_GENERATION_ENABLED:'true',AI_PROVIDER:'openrouter',OPENROUTER_API_KEY:'synthetic',OPENROUTER_MODEL:'openai/test',AI_REQUEST_RESERVE_MICRO:'10000'};
 let calls=0;let onCloud=()=>{};let response=result;const fetcher=async(url,opts)=>{if(url.endsWith('/key'))return {ok:true,json:async()=>({data:{limit:1,limit_remaining:1,usage:0,limit_reset:null,include_byok_in_limit:true}})};calls++;const body=JSON.parse(opts.body);assert.ok(!opts.body.includes('PERSONAL NAME'));assert.ok(!opts.body.includes('777123456'));assert.equal(body.provider.data_collection,'deny');onCloud(body);return {ok:true,json:async()=>({choices:[{finish_reason:'stop',message:{content:JSON.stringify(response)}}],usage:{cost:0.001},model:'openai/test'})};};
 const request=(path='a/ai-routines',method='POST',body=input,staff={id:'m',role:'manager'},extra={},transport=fetcher)=>{const url=new URL('https://test/v1/customers/'+path);return handleAIRoutines(new Request(url,{method,...(['GET','DELETE'].includes(method)?{}:{body:JSON.stringify(body)})}),{...env,...extra},staff,url,transport);};
 return {sqlite,DB,env,request,fetcher,get calls(){return calls;},set onCloud(fn){onCloud=fn;},set response(value){response=value;}};
}
test('generated routine includes actual model result, catalog validation, review uncertainty and budget settlement',async()=>{
 const f=fixture();const response=await f.request();assert.equal(response.status,201);const body=await response.json();assert.equal(body.origin,'ai_generated_proposal');assert.equal(body.aiGenerated,true);assert.equal(body.scientificVerified,false);assert.equal(body.status,'needs_review');assert.deepEqual(body.result.steps,result.steps);assert.equal(body.review.currentProductsCompatibility,'not_verified');assert.equal(f.calls,1);const budget=f.sqlite.prepare('SELECT spent,reserved FROM ai_budget').get();assert.equal(budget.spent,1000);assert.equal(budget.reserved,0);assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM routines').get().n,0);
});
test('manager and explicit independent customer AI consent are mandatory',async()=>{
 const f=fixture();assert.equal((await f.request(undefined,undefined,undefined,{id:'e',role:'employee'})).status,403);f.sqlite.exec("UPDATE customers SET cloud_ai_consent=0 WHERE id='a'");assert.equal((await f.request()).status,403);assert.equal(f.calls,0);
});
test('feature flags and provider budgets fail closed without inference',async()=>{
 const f=fixture();assert.equal((await f.request(undefined,undefined,undefined,undefined,{AI_ROUTINE_GENERATION_ENABLED:'false'})).status,503);const denied=async()=>({ok:true,json:async()=>({data:{limit:2,limit_remaining:2,usage:0,limit_reset:null,include_byok_in_limit:true}})});assert.equal((await f.request(undefined,undefined,undefined,undefined,{},denied)).status,503);assert.equal(f.calls,0);assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM ai_requests').get().n,0);
});
test('strict request rejects duplicates, financial fields and unverified products',async()=>{
 const f=fixture();for(const body of [{...input,price:1},{...input,productIds:['p','p']},{...input,period:'medical'}])assert.equal((await f.request(undefined,undefined,body)).status,400);assert.equal((await f.request(undefined,undefined,{...input,productIds:['draft']})).status,409);assert.equal(f.calls,0);
});
test('exact retries are idempotent and cannot cross customer or manager scopes',async()=>{
 const f=fixture();await f.request();assert.equal((await (await f.request()).json()).idempotent,true);assert.equal((await f.request('a/ai-routines/r1','GET')).status,200);assert.equal((await f.request('b/ai-routines/r1','GET')).status,404);assert.equal((await f.request('a/ai-routines/r1','GET',undefined,{id:'other',role:'manager'})).status,404);assert.equal((await f.request(undefined,undefined,{...input,period:'evening'})).status,409);assert.equal(f.calls,1);
});
test('exact sensitivity prevents generation instead of implying safety',async()=>{
 const f=fixture();f.sqlite.prepare("UPDATE customers SET cosmetic_profile_json=? WHERE id='a'").run(JSON.stringify({...profile,reported_sensitivities:'Glycerin'}));assert.equal((await f.request()).status,422);assert.equal(f.calls,0);
});
test('missing profile uses actual GPT clarification; unsolicited routine is rejected',async()=>{
 const f=fixture();f.sqlite.prepare("UPDATE customers SET cosmetic_profile_json=? WHERE id='a'").run(JSON.stringify({goals:'hydration'}));f.response={...result,kind:'clarification',steps:[],questions:['What sensitivities and current products are reported?']};const response=await f.request();assert.equal(response.status,201);assert.equal((await response.json()).status,'clarification');assert.equal(f.calls,1);
 const g=fixture();g.sqlite.exec("UPDATE customers SET cosmetic_profile_json='{}' WHERE id='a'");assert.equal((await g.request()).status,422);assert.equal(g.sqlite.prepare('SELECT status FROM ai_routine_proposals').get().status,'failed');
});
test('invented products, sources and unsupported claim text are rejected',async()=>{
 for(const change of [{...result,steps:[{...result.steps[0],productId:'invented'}]},{...result,steps:[{...result.steps[0],productRevision:2}]},{...result,steps:[{...result.steps[0],evidenceIds:['fiction']}]},{...result,claims:[{text:'safe for everyone',productId:'p',evidenceId:'fiction'}]},{...result,profit:1}]){const f=fixture();f.response=change;assert.equal((await f.request()).status,422);assert.equal(f.sqlite.prepare('SELECT result_json FROM ai_routine_proposals').get().result_json,null);}
});
test('consent withdrawn during cloud generation prevents storage and display while settling known cost',async()=>{
 const f=fixture();f.onCloud=()=>f.sqlite.exec("UPDATE customers SET cloud_ai_consent=0 WHERE id='a'");assert.equal((await f.request()).status,403);const proposal=f.sqlite.prepare('SELECT status,result_json FROM ai_routine_proposals').get();assert.equal(proposal.status,'invalidated');assert.equal(proposal.result_json,null);assert.equal(f.sqlite.prepare('SELECT spent FROM ai_budget').get().spent,1000);
});
test('withdrawal and regrant are detected by consent audit epoch even with identical timestamp',async()=>{
 const f=fixture();f.onCloud=()=>{f.sqlite.exec("INSERT INTO audit_events(id,staff_id,action,entity_id) VALUES('revoke','m','cloud_ai_consent_revoked','a'),('regrant','m','cloud_ai_consent_granted','a')");};assert.equal((await f.request()).status,409);assert.equal(f.sqlite.prepare('SELECT result_json FROM ai_routine_proposals').get().result_json,null);
});
test('product or profile changes invalidate stored result and prevent stale retrieval',async()=>{
 for(const change of ["UPDATE products SET revision=2 WHERE id='p'","UPDATE customers SET cosmetic_profile_json='{}' WHERE id='a'"]){const f=fixture();await f.request();f.sqlite.exec(change);assert.equal((await f.request('a/ai-routines/r1','GET')).status,409);assert.equal(f.sqlite.prepare('SELECT result_json FROM ai_routine_proposals').get().result_json,null);}
});
test('provider failure has no fallback and keeps reservation uncertain',async()=>{
 const f=fixture();const fail=async(url,opts)=>url.endsWith('/key')?f.fetcher(url,opts):{ok:false,status:502};assert.equal((await f.request(undefined,undefined,undefined,undefined,{},fail)).status,503);assert.equal(f.sqlite.prepare('SELECT reserved FROM ai_budget').get().reserved,10000);assert.equal(f.sqlite.prepare('SELECT status FROM ai_requests').get().status,'uncertain');assert.equal(f.sqlite.prepare('SELECT result_json FROM ai_routine_proposals').get().result_json,null);
});
test('unknown cost remains uncertain and cannot create a scientific-looking result',async()=>{
 const f=fixture();const unknown=async(url,opts)=>url.endsWith('/key')?f.fetcher(url,opts):{ok:true,json:async()=>({choices:[{finish_reason:'stop',message:{content:JSON.stringify(result)}}],usage:{}})};assert.equal((await f.request(undefined,undefined,undefined,undefined,{},unknown)).status,503);assert.equal(f.sqlite.prepare('SELECT status FROM ai_routine_proposals').get().status,'uncertain');assert.equal(f.sqlite.prepare('SELECT reserved FROM ai_budget').get().reserved,10000);
});
test('manager deletion works after withdrawal, with scope isolation and audit',async()=>{
 const f=fixture();await f.request();f.sqlite.exec("UPDATE customers SET cloud_ai_consent=0 WHERE id='a'");assert.equal((await f.request('a/ai-routines/r1','DELETE',undefined,{id:'other',role:'manager'})).status,404);assert.equal((await f.request('a/ai-routines/r1','DELETE')).status,200);assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM ai_routine_proposals').get().n,0);assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM audit_events WHERE action='ai_routine_deleted'").get().n,1);
});
test('audit failure rolls back generated persistence without leaking output',async()=>{
 const f=fixture();f.sqlite.exec("CREATE TRIGGER fail_ai_routine_audit BEFORE INSERT ON audit_events WHEN NEW.action='ai_routine_generated' BEGIN SELECT RAISE(ABORT,'test'); END");assert.equal((await f.request()).status,503);assert.equal(f.sqlite.prepare('SELECT result_json FROM ai_routine_proposals').get().result_json,null);assert.equal(f.sqlite.prepare('SELECT status FROM ai_routine_proposals').get().status,'uncertain');
});
test('budget metadata callback cannot race consent withdrawal into a cloud call',async()=>{
 const f=fixture();const withdraw=async(url,opts)=>{const result=await f.fetcher(url,opts);if(url.endsWith('/key'))f.sqlite.exec("UPDATE customers SET cloud_ai_consent=0 WHERE id='a'");return result;};assert.equal((await f.request(undefined,undefined,undefined,undefined,{},withdraw)).status,403);assert.equal(f.calls,0);assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM ai_requests').get().n,0);
});
test('transactional authorization guard prevents storage after a last-moment withdrawal',async()=>{
 const f=fixture();const wrapped={...f.DB,batch:async statements=>{if(statements.length===2){f.sqlite.exec("UPDATE customers SET cloud_ai_consent=0 WHERE id='a'");}return f.DB.batch(statements);}};assert.ok([403,409].includes((await f.request(undefined,undefined,undefined,undefined,{DB:wrapped})).status));assert.equal(f.sqlite.prepare('SELECT result_json FROM ai_routine_proposals').get().result_json,null);
});
test('verified evidence is supplied to GPT and exact claim provenance is retained',async()=>{
 const f=fixture();f.sqlite.exec("INSERT INTO product_evidence(id,product_id,product_revision,source_url,claim,evidence_type,review_status) VALUES('label','p',1,'https://manufacturer.example/label','Use according to the label','label','verified')");let found=false;f.onCloud=body=>{const context=JSON.parse(body.messages[1].content);found=context.evidence.some(e=>e.id==='label'&&e.scope==='label_information_not_efficacy');};f.response={...result,steps:[{...result.steps[0],evidenceIds:['label']}],claims:[{text:'Use according to the label',productId:'p',evidenceId:'label'}]};const response=await f.request();assert.equal(response.status,201);assert.equal(found,true);assert.equal((await response.json()).result.claims[0].evidenceId,'label');
});

test('known ingredient interaction precautions cannot become a generated routine',()=>{
 const ctx={missing:[],products:[{id:'p',revision:1}],evidence:[],suitability:{products:[{status:'individual_suitability_unestablished'}]},ingredients:{compatibility:{status:'precautions_found'}}};assert.equal(validateAIRoutineResult(result,ctx,'morning'),null);assert.ok(validateAIRoutineResult({...result,kind:'clarification',steps:[],questions:['Resolve the verified interaction before adopting a routine']},ctx,'morning'));
});
function memory(f,key,value,staffId='m',customerId='a'){f.sqlite.prepare("INSERT INTO customer_memory(customer_id,staff_id,memory_key,value,state) VALUES(?,?,?,?,'active')").run(customerId,staffId,key,value);}
test('curated sensitivity conflict reaches model and rejects routine while allowing actual clarification',async()=>{
 const f=fixture();memory(f,'reported_sensitivities','Glycerin');f.onCloud=body=>{const context=JSON.parse(body.messages[1].content);assert.equal(context.curatedMemory.memories[0].value,'Glycerin');assert.ok(context.memoryProfileConflicts.includes('reported_sensitivities'));assert.equal(context.memorySuitability.products[0].status,'reported_sensitivity_match');};f.response={...result,kind:'clarification',steps:[],questions:['Does the reported Glycerin sensitivity remain current?']};const response=await f.request(undefined,undefined,undefined,undefined,{AI_CUSTOMER_MEMORY_ENABLED:'true'});assert.equal(response.status,201);assert.equal((await response.json()).status,'clarification');
 const g=fixture();memory(g,'reported_sensitivities','Glycerin');assert.equal((await g.request(undefined,undefined,undefined,undefined,{AI_CUSTOMER_MEMORY_ENABLED:'true'})).status,422);
});
test('curated routine memory never crosses manager or customer scopes',async()=>{
 const f=fixture();memory(f,'reported_sensitivities','Glycerin','other');memory(f,'reported_sensitivities','Glycerin','m','b');f.onCloud=body=>assert.deepEqual(JSON.parse(body.messages[1].content).curatedMemory.memories,[]);assert.equal((await f.request(undefined,undefined,undefined,undefined,{AI_CUSTOMER_MEMORY_ENABLED:'true'})).status,201);
});
test('memory correction during budget check prevents inference and reservation',async()=>{
 const f=fixture();memory(f,'goals','hydration');const correct=async(url,opts)=>{const response=await f.fetcher(url,opts);if(url.endsWith('/key'))f.sqlite.exec("UPDATE customer_memory SET value='clarify',revision=revision+1");return response;};assert.equal((await f.request(undefined,undefined,undefined,undefined,{AI_CUSTOMER_MEMORY_ENABLED:'true'},correct)).status,409);assert.equal(f.calls,0);assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM ai_requests').get().n,0);
});
test('memory deletion during inference prevents result storage and retrieval',async()=>{
 const f=fixture();memory(f,'goals','hydration');f.onCloud=()=>f.sqlite.exec("UPDATE customer_memory SET value='',state='deleted',revision=revision+1");assert.equal((await f.request(undefined,undefined,undefined,undefined,{AI_CUSTOMER_MEMORY_ENABLED:'true'})).status,409);assert.equal(f.sqlite.prepare('SELECT result_json FROM ai_routine_proposals').get().result_json,null);
});
test('atomic memory guard rejects corrections immediately before persistence',async()=>{
 const f=fixture();memory(f,'goals','hydration');const wrapped={...f.DB,batch:async statements=>{if(statements.length===2&&f.sqlite.prepare('SELECT status FROM ai_requests LIMIT 1').get()?.status==='settled')f.sqlite.exec("UPDATE customer_memory SET value='different',revision=revision+1");return f.DB.batch(statements);}};assert.equal((await f.request(undefined,undefined,undefined,undefined,{DB:wrapped,AI_CUSTOMER_MEMORY_ENABLED:'true'})).status,409);assert.equal(f.sqlite.prepare('SELECT result_json FROM ai_routine_proposals').get().result_json,null);
});
test('stored AI routine cannot be displayed after a memory correction',async()=>{
 const f=fixture();memory(f,'goals','hydration');assert.equal((await f.request(undefined,undefined,undefined,undefined,{AI_CUSTOMER_MEMORY_ENABLED:'true'})).status,201);f.sqlite.exec("UPDATE customer_memory SET value='different',revision=revision+1");assert.equal((await f.request('a/ai-routines/r1','GET',undefined,undefined,{AI_CUSTOMER_MEMORY_ENABLED:'true'})).status,409);assert.equal(f.sqlite.prepare('SELECT result_json FROM ai_routine_proposals').get().result_json,null);
});
test('scoped proposal listing exposes bounded metadata only, never generated text',async()=>{
 const f=fixture();await f.request();const response=await (await f.request('a/ai-routines','GET')).json();assert.equal(response.proposals.length,1);assert.equal(response.proposals[0].id,'r1');assert.equal(response.proposals[0].period,'morning');assert.equal(response.proposals[0].result,undefined);assert.equal((await (await f.request('b/ai-routines','GET')).json()).proposals.length,0);assert.equal((await (await f.request('a/ai-routines','GET',undefined,{id:'other',role:'manager'})).json()).proposals.length,0);f.sqlite.exec("UPDATE customers SET cloud_ai_consent=0 WHERE id='a'");assert.equal((await f.request('a/ai-routines','GET')).status,403);
});
test('maximum product and memory context keeps every D1 statement within 100 bound parameters',async()=>{
 const f=fixture();const productIds=['p','q'];for(let i=0;i<6;i++){const key='extra'+i;productIds.push(key);f.sqlite.prepare("INSERT INTO products(id,name,review_status,ingredients_json) VALUES(?,?,'verified','[\"Glycerin\"]')").run(key,key);}
 for(const key of ['skin_type','hair_type','scalp_characteristics','goals','reported_sensitivities','current_products','preferences','reported_reactions','user_reported_note'])memory(f,key,'none');
 const wrapped={...f.DB,prepare(sql){const statement=f.DB.prepare(sql);return {...statement,bind(...args){assert.ok(args.length<=100,'too many D1 parameters: '+args.length);return statement.bind(...args);}};}};
 f.response={...result,kind:'clarification',steps:[],questions:['Please clarify the curated history before adopting a routine']};assert.equal((await f.request(undefined,undefined,{...input,productIds},undefined,{DB:wrapped,AI_CUSTOMER_MEMORY_ENABLED:'true'})).status,201);
});
