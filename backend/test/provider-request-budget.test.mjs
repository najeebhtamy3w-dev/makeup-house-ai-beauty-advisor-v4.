import test from 'node:test';
import assert from 'node:assert/strict';
import {verifyProviderRequestBudget,BudgetPreflightError} from '../src/provider-request-budget.mjs';
const env={OPENROUTER_API_KEY:'runtime-test-secret',OPENROUTER_MODEL:'openai/gpt-4.1-mini'};
const request={instructions:'scientific advisor',input:'بشرتي دهنية',maxOutputTokens:512};
function fixture(change={}){
 const key={limit:1,limit_remaining:0.9,usage:0.1,limit_reset:null,include_byok_in_limit:true,workspace_id:'test-workspace',expires_at:null,...change.key};
 const endpoint={model_id:env.OPENROUTER_MODEL,context_length:10000,max_prompt_tokens:8192,max_completion_tokens:2048,tag:'openai',supported_parameters:['max_tokens','tools'],pricing:{prompt:'0.0000004',completion:'0.0000016',request:'0',image:'0'},...change.endpoint};
 const data={id:env.OPENROUTER_MODEL,architecture:{output_modalities:['text']},endpoints:[endpoint],...change.model};
 const calls=[];
 const fetcher=async(url,options)=>{
 calls.push({url,options});
 assert.equal(options.method,'GET');assert.equal(options.redirect,'error');assert.equal(options.headers.Authorization,'Bearer runtime-test-secret');assert.ok(options.signal instanceof AbortSignal);assert.equal(options.body,undefined);
 if(change.error)throw new Error('upstream echoed runtime-test-secret');
 if(change.status)return new Response('runtime-test-secret',{status:change.status});
 const result=url.endsWith('/key')?{data:key}:url.includes('/byok?')?(change.byok??{data:[],total_count:0}):{data};
 return Response.json(result);
 };
 return {calls,fetcher,endpoint};
}
async function run(change={},options={},req=request){const f=fixture(change);return {result:await verifyProviderRequestBudget(env,req,{reservedMicro:100000,maxCalls:2,fetcher:f.fetcher,...options}),...f};}
const rejects=(fn,code)=>assert.rejects(fn,e=>e instanceof BudgetPreflightError&&e.code===code&&!e.message.includes('runtime-test-secret'));
test('reads only exact authenticated metadata paths, full-context cost and transport ceilings; does not authorize paid generation',async()=>{
 const {result:r,calls}=await run();
 assert.deepEqual(calls.map(c=>c.url),['https://openrouter.ai/api/v1/key','https://openrouter.ai/api/v1/byok?workspace_id=test-workspace&limit=1','https://openrouter.ai/api/v1/models/openai/gpt-4.1-mini/endpoints']);
 // Exact outgoing price ceilings also determine the integer preflight bound.
 assert.equal(r.promptTokenBound,8192);assert.equal(r.perCallWorstCaseMicro,4096);assert.equal(r.worstCaseMicro,8192);
 assert.equal(r.paidCallAllowed,false);assert.equal(r.blockedReason,'PLUGIN_SETTINGS_UNVERIFIED');assert.equal(r.body,undefined);
 assert.deepEqual(r.proposedBody.provider,{only:['openai'],allow_fallbacks:false,require_parameters:true,data_collection:'deny',max_price:{prompt:'0.4',completion:'1.6',request:'0',image:'0'}});
 assert.equal(r.proposedBody.n,1);assert.equal(r.proposedBody.max_tokens,512);assert.equal(r.proposedBody.stream,false);
 assert.ok(!JSON.stringify(r).includes('runtime-test-secret'));assert.ok(!JSON.stringify(r).includes('test-workspace'));
});
test('uses highest context and rates across endpoint variants, never cheapest catalog price',async()=>{
 const f=fixture();const expensive={...f.endpoint,tag:'openai/variant',max_prompt_tokens:9000,pricing:{prompt:'0.0000031',completion:'0.00000401',request:'0',image:'0'}};
 const {result}=await run({model:{endpoints:[f.endpoint,expensive]}});
 assert.equal(result.worstCaseMicro,59908);
 assert.deepEqual(result.proposedBody.provider.only,['openai','openai/variant']);
});
test('blocks entire multi-call plan before generation if reservation or provider remaining is insufficient',async()=>{
 await rejects(()=>run({}, {reservedMicro:8191}),'WORST_CASE_EXCEEDS_BUDGET');
 await rejects(()=>run({key:{limit_remaining:0.001,usage:0.999}}),'PROVIDER_WORST_CASE_EXCEEDS_BALANCE');
 await rejects(()=>run({endpoint:{context_length:1000000,max_prompt_tokens:1000000}}),'WORST_CASE_EXCEEDS_BUDGET');
});
test('rejects unverified, recurring, excessive or inconsistent provider budgets',async()=>{
 for(const key of [{limit:null},{limit:1.000001},{limit_reset:'monthly'},{limit_reset:undefined},{include_byok_in_limit:false},{limit_remaining:NaN},{limit_remaining:1.1},{usage:0.2},{expires_at:'invalid'},{expires_at:'2020-01-01'}])await rejects(()=>run({key}),'KEY_BUDGET_UNVERIFIED');
});
test('blocks unknown workspace, any BYOK and incomplete inventory; no zero-usage bypass',async()=>{
 await rejects(()=>run({key:{workspace_id:undefined,byok_usage:0}}),'BYOK_CONFIGURATION_UNVERIFIED');
 for(const byok of [{data:[{disabled:true}],total_count:1},{data:[],total_count:1},{data:[]}])await rejects(()=>run({byok}),'BYOK_CONFIGURATION_UNVERIFIED');
});
test('images, embedded image transcripts and server tools cannot pass text-only bounds',async()=>{
 await rejects(()=>run({}, {},{...request,imageInputs:['data:image/png;base64,YQ==']}),'IMAGE_PRICING_UNVERIFIED');
 await rejects(()=>run({}, {},{...request,toolMessages:[{role:'assistant',content:[{type:'image_url'}]}]}),'REQUEST_INVALID');
 await rejects(()=>run({}, {},{...request,tools:[{type:'openrouter:web_search'}]}),'REQUEST_UNSUPPORTED');
 await rejects(()=>run({}, {},{...request,plugins:[]}),'REQUEST_UNSUPPORTED');
});
test('refuses missing/unknown/nonzero ancillary or malformed pricing without rounding down',async()=>{
 for(const pricing of [{prompt:'0',completion:'0',request:'0.01',image:'0'},{prompt:'1e-8',completion:'0',request:'0',image:'0'},{prompt:'0',completion:'0',request:'0',image:'0',reasoning:'0.01'},{prompt:0,completion:'0',request:'0',image:'0'}])await rejects(()=>run({endpoint:{pricing}}),'PRICING_UNVERIFIED');
});
test('refuses wrong model, missing limits, unsupported output/tool bounds and model aliases',async()=>{
 await rejects(()=>run({model:{id:'another/model'}}),'MODEL_METADATA_UNVERIFIED');
 for(const endpoint of [{max_prompt_tokens:0},{max_completion_tokens:100},{supported_parameters:[]},{context_length:1},{tag:'invalid tag'}])await rejects(()=>run({endpoint}),'MODEL_METADATA_UNVERIFIED');
 const f=fixture();await rejects(()=>verifyProviderRequestBudget({...env,OPENROUTER_MODEL:'openai/gpt-4.1-mini:online'},request,{reservedMicro:10000,fetcher:f.fetcher}),'PROVIDER_CONFIGURATION_UNVERIFIED');assert.equal(f.calls.length,0);
});
test('bounds cover all tool schema and tool transcript, not merely user text',async()=>{
 const req={...request,tools:[{type:'function',function:{name:'lookup',parameters:{type:'object',properties:{}}}}],toolMessages:[{role:'assistant',content:null,tool_calls:[{id:'one',type:'function',function:{name:'lookup',arguments:'{}'}}]},{role:'tool',tool_call_id:'one',content:'x'.repeat(10000)}]};
 const {result}=await run({}, {},req);assert.equal(result.worstCaseMicro,8192);assert.equal(result.proposedBody.messages.length,4);
 await rejects(()=>run({endpoint:{supported_parameters:['max_tokens']}},{},req),'MODEL_METADATA_UNVERIFIED');
});
test('rejects unbounded call counts and local reservations before metadata; no true flag bypass',async()=>{
 for(const options of [{reservedMicro:0},{reservedMicro:1000001},{maxCalls:5},{maxCalls:1.5}])await rejects(()=>run({},options),'LOCAL_RESERVATION_UNVERIFIED');
 const f=fixture();await rejects(()=>verifyProviderRequestBudget(env,{...request,providerVerified:true},{reservedMicro:100000,fetcher:f.fetcher}),'REQUEST_UNSUPPORTED');assert.equal(f.calls.length,0);
});
test('upstream HTTP/network failures are sanitized; no paid retry or raw upstream body',async()=>{
 for(const change of [{status:403},{status:429},{error:true}]){const f=fixture(change);await rejects(()=>verifyProviderRequestBudget(env,request,{reservedMicro:100000,fetcher:f.fetcher}),'PROVIDER_METADATA_UNAVAILABLE');assert.equal(f.calls.length,1);}
});
test('copies the exact request before asynchronous metadata reads',async()=>{
 const f=fixture(),req={...request};const p=verifyProviderRequestBudget(env,req,{reservedMicro:100000,fetcher:f.fetcher});req.input='changed';const r=await p;assert.equal(r.proposedBody.messages[1].content,request.input);
});

test('manager request-budget inspection is wired, read-only and sanitized when blocked',async()=>{const {handleBudgetStatus}=await import('../src/budget-status.mjs');const url=new URL('https://test/v1/runtime/ai-request-budget'),r=new Request(url);assert.equal((await handleBudgetStatus(r,{}, {role:'employee'},url,()=>{assert.fail('forbidden metadata call');})).status,403);const response=await handleBudgetStatus(r,{}, {role:'manager'},url);assert.equal(response.status,200);const data=await response.json();assert.equal(data.paidCallAllowed,false);assert.equal(data.status,'BLOCKED');assert.equal(data.reason,'PROVIDER_CONFIGURATION_UNVERIFIED');assert.ok(!JSON.stringify(data).includes('runtime-test-secret'));});

test('provider metadata HTTP status is diagnostic-only and never echoes error bodies or secrets',async()=>{const {handleBudgetStatus}=await import('../src/budget-status.mjs');const url=new URL('https://test/v1/runtime/ai-request-budget');const response=await handleBudgetStatus(new Request(url),{...env,AI_REQUEST_RESERVE_MICRO:'10000'},{role:'manager'},url,async()=>new Response('runtime-test-secret',{status:401}));const body=await response.json();assert.equal(body.paidCallAllowed,false);assert.equal(body.providerStatus,401);assert.equal(body.operation,'key_metadata');assert.ok(!JSON.stringify(body).includes('runtime-test-secret'));});

test('actual generation transport checks the wire request and blocks every unverified paid route',async()=>{
 const {guardedProviderTransport}=await import('../src/provider-dispatch.mjs');
 const {generateRouter}=await import('../src/openrouter.mjs');
 const f=fixture();
 const transport=guardedProviderTransport(env,{cap:4096,authorize:async()=>true,fetcher:f.fetcher});
 await assert.rejects(generateRouter(env,request,transport),/PLUGIN_SETTINGS_UNVERIFIED/);
 assert.equal(f.calls.length,3);
 const tooSmall=guardedProviderTransport(env,{cap:4095,authorize:async()=>true,fetcher:f.fetcher});
 await assert.rejects(generateRouter(env,request,tooSmall),/WORST_CASE_EXCEEDS_BUDGET/);
 assert.equal(f.calls.length,6);
 await assert.rejects(generateRouter(env,{...request,imageInputs:['data:image/png;base64,YQ==']},transport),/IMAGE_PRICING_UNVERIFIED/);
 for(const url of ['https://openrouter.ai/api/v1/embeddings','https://api.openai.com/v1/responses']){
  await assert.rejects(transport(url,{method:'POST'}),/PROVIDER_MODALITY_PRICING_UNVERIFIED/);
 }
 assert.equal(f.calls.length,6);
});

test('outstanding reservations from a previous month constrain concurrent lifetime admission',async()=>{
 const {lifetimeBudgetCondition}=await import('../src/provider-dispatch.mjs');
 const {sqliteFixture}=await import('../test-support/sqlite.mjs');
 const {sqlite}=sqliteFixture();
 sqlite.exec(`INSERT INTO staff VALUES('lifetime','manager',1);
 INSERT INTO ai_budget(month,limit_micro,reserved) VALUES('2025-12',1000000,600000);
 INSERT INTO ai_budget(month,limit_micro) VALUES('2026-01',1000000);
 INSERT INTO ai_requests(id,staff_id,month,reserved_micro,status) VALUES('old','lifetime','2025-12',600000,'uncertain');`);
 const reserve=id=>sqlite.prepare(`INSERT INTO ai_requests(id,staff_id,month,reserved_micro,status)
 SELECT ?,'lifetime','2026-01',300000,'reserved' WHERE ${lifetimeBudgetCondition}`).run(id,300000);
 const results=await Promise.all(['first','second'].map(id=>Promise.resolve().then(()=>reserve(id))));
 assert.equal(results.reduce((sum,row)=>sum+row.changes,0),1);
 assert.equal(sqlite.prepare("SELECT status FROM ai_requests WHERE id='old'").get().status,'uncertain');
});

test('malformed runtime credential is identified without network dispatch or secret disclosure',async()=>{
 let calls=0;
 for(const value of ['runtime secret','runtime\nsecret','runtime\rsecret','مفتاح']){
  await assert.rejects(()=>verifyProviderRequestBudget({...env,OPENROUTER_API_KEY:value},request,{reservedMicro:100000,fetcher:async()=>{calls++;throw Error('must not dispatch');}}),e=>e.code==='PROVIDER_CREDENTIAL_FORMAT_INVALID'&&!e.message.includes(value));
 }
 assert.equal(calls,0);
});

test('non-JSON successful provider response is diagnosed without copying its body',async()=>{
 await assert.rejects(()=>verifyProviderRequestBudget(env,request,{reservedMicro:100000,fetcher:async()=>new Response('<html>upstream-private-content</html>',{status:200})}),e=>e.code==='PROVIDER_METADATA_INVALID_RESPONSE'&&e.providerStatus===200&&e.operation==='key_metadata'&&!e.message.includes('upstream-private-content'));
});

test('transport diagnostics expose bounded categories only, never provider messages',async()=>{
 for(const [message,reason] of [['Illegal invocation','ILLEGAL_INVOCATION'],['Header invalid secret-value','HEADER_REJECTED'],['AbortSignal.timeout is not a function','TIMEOUT_API_UNAVAILABLE'],['untrusted-upstream-secret',null]]){
  await assert.rejects(()=>verifyProviderRequestBudget(env,request,{reservedMicro:100000,fetcher:async()=>{throw new TypeError(message);}}),e=>e.code==='PROVIDER_METADATA_UNAVAILABLE'&&e.transportError==='TypeError'&&e.transportReason===reason&&!JSON.stringify(e).includes(message));
 }
});

test('server-only management read credential is restricted to identity and BYOK GET metadata',async()=>{
 const f=fixture(),calls=[],admin='test-management-read-secret';
 const fetcher=async(url,options)=>{
  calls.push({url,authorization:options.headers.Authorization});
  assert.equal(options.method,'GET');assert.equal(options.body,undefined);
  if(url.endsWith('/key')&&options.headers.Authorization==='Bearer '+admin)return Response.json({data:{is_management_key:true}});
  if(url.includes('/byok?')){assert.equal(options.headers.Authorization,'Bearer '+admin);return Response.json({data:[],total_count:0});}
  assert.equal(options.headers.Authorization,'Bearer runtime-test-secret');
  return f.fetcher(url,options);
 };
 const result=await verifyProviderRequestBudget({...env,OPENROUTER_MANAGEMENT_READ_KEY:admin},request,{reservedMicro:100000,fetcher});
 assert.equal(result.paidCallAllowed,false);assert.equal(result.blockedReason,'PLUGIN_SETTINGS_UNVERIFIED');
 assert.equal(calls.filter(c=>c.authorization==='Bearer '+admin).length,2);
 assert.equal(JSON.stringify(result).includes(admin),false);
});
test('ordinary inference key cannot masquerade as management credential',async()=>{
 let calls=0;
 await assert.rejects(()=>verifyProviderRequestBudget({...env,OPENROUTER_MANAGEMENT_READ_KEY:'test-management-read-secret'},request,{reservedMicro:100000,fetcher:async(url)=>{calls++;return Response.json({data:url.endsWith('/key')&&calls===1?{limit:1,limit_remaining:1,usage:0,limit_reset:null,include_byok_in_limit:true,workspace_id:'test-workspace'}:{is_management_key:false}});}}),e=>e.code==='PROVIDER_MANAGEMENT_CREDENTIAL_UNVERIFIED');
 assert.equal(calls,2);
});

test('nullable prompt ceiling uses the entire context and recognizes advertised completion-limit spelling',async()=>{
 const {result}=await run({endpoint:{max_prompt_tokens:null,supported_parameters:['max_completion_tokens','tools']}});
 assert.equal(result.promptTokenBound,10000);
 assert.equal(result.perCallWorstCaseMicro,4820);
 assert.equal(result.worstCaseMicro,9640);
 assert.equal(result.paidCallAllowed,false);
});
test('actual text metadata shape remains blocked if its full-context reserve is insufficient',async()=>{
 await rejects(()=>run({endpoint:{context_length:1047576,max_prompt_tokens:null,max_completion_tokens:942818,supported_parameters:['max_completion_tokens','tools'],pricing:{prompt:'0.0000004',completion:'0.0000016',input_cache_read:'0.0000001',discount:0}}}),'WORST_CASE_EXCEEDS_BUDGET');
});

test('current text-only pricing yields a bounded plan, still blocked on effective plugin settings',async()=>{
 const {result}=await run({endpoint:{context_length:1047576,max_prompt_tokens:null,max_completion_tokens:942818,supported_parameters:['max_completion_tokens','tools'],pricing:{prompt:'0.0000004',completion:'0.0000016',input_cache_read:'0.0000001',discount:0}}},{reservedMicro:900000});
 assert.equal(result.perCallWorstCaseMicro,419850);assert.equal(result.worstCaseMicro,839700);
 assert.equal(result.proposedBody.provider.max_price.request,'0');assert.equal(result.proposedBody.provider.max_price.image,'0');
 assert.equal(result.paidCallAllowed,false);assert.equal(result.blockedReason,'PLUGIN_SETTINGS_UNVERIFIED');
});
test('fractional wire caps round up and reject unknown fees and cache premiums',async()=>{
 const {result}=await run({endpoint:{pricing:{prompt:'0.000000400000000001',completion:'0.0000016'}}});
 assert.equal(result.proposedBody.provider.max_price.prompt,'0.401');
 for(const extra of [{input_cache_read:'0.0000005'},{input_cache_write:'0.001'},{unknown_fee:'0.001'},{overrides:[{prompt:'1'}]}]){
  await rejects(()=>run({endpoint:{pricing:{prompt:'0.0000004',completion:'0.0000016',...extra}}}),'PRICING_UNVERIFIED');
 }
});

test('expired management credential is distinguished from the working inference key without revealing either credential',async()=>{
 const f=fixture();
 await assert.rejects(()=>verifyProviderRequestBudget({...env,OPENROUTER_MANAGEMENT_READ_KEY:'expired-management-test'},request,{reservedMicro:100000,fetcher:async(url,options)=>options.headers.Authorization==='Bearer expired-management-test'?new Response('private provider text',{status:401}):f.fetcher(url,options)}),e=>e.code==='PROVIDER_METADATA_UNAVAILABLE'&&e.operation==='management_identity'&&e.providerStatus===401&&!JSON.stringify(e).includes('expired-management-test')&&!JSON.stringify(e).includes('private provider text'));
 assert.equal(f.calls.length,1);
});

test('administrative observation cannot authorize a different inference workspace',async()=>{
 const f=fixture();
 await assert.rejects(()=>verifyProviderRequestBudget({...env,AI_TEST_WINDOW_ID:'scoped'},request,{reservedMicro:100000,fetcher:f.fetcher}),e=>e.code==='ADMINISTRATIVE_WORKSPACE_MISMATCH');
 assert.equal(f.calls.length,1);
});
test('a verified exhausted provider key is not a request reservation or metadata failure',async()=>{
 await rejects(()=>run({key:{limit_remaining:0,usage:1}}),'PROVIDER_BUDGET_EXHAUSTED');
});
