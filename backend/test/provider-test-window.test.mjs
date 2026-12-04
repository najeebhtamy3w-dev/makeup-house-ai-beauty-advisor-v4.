import test from 'node:test';
import assert from 'node:assert/strict';
import {testWindowCurrent,testWindowAllowsProvider,testWindowAllowsInput,sha256,disabledTestPlugins} from '../src/provider-test-window.mjs';
const now=Date.now();
const record={authority:'OWNER_V2.3',enabled:true,id:'test',observedAt:new Date(now-1000).toISOString(),expiresAt:new Date(now+30000).toISOString(),origin:'https://preview.example',model:'openai/gpt-4.1-mini',staffId:'owner',workspaceId:'test',plugins:disabledTestPlugins.map(x=>({...x,preventOverrides:false})),questionHashes:[],syntheticCustomerIds:[],syntheticProductIds:[]};
const env={AI_TEST_WINDOW_ID:'test',AI_RUNTIME_ORIGIN:record.origin,OPENROUTER_MODEL:record.model,OPENROUTER_API_KEY:'synthetic-key',AI_RUNTIME_TEST_SCOPE:true};
test('temporary administrative proof expires, cannot renew itself or authorize other origins/models/known settings',()=>{
 assert.equal(testWindowCurrent(env,record,now),true);
 for(const r of [{...record,enabled:false},{...record,authority:'client'},{...record,expiresAt:new Date(now-1).toISOString()},{...record,observedAt:new Date(now+1).toISOString()},{...record,expiresAt:new Date(now+3600001).toISOString()},{...record,plugins:[...record.plugins.slice(1)]},{...record,plugins:record.plugins.map(p=>({...p,preventOverrides:true}))}])assert.equal(testWindowCurrent(env,r,now),false);
 for(const e of [{...env,AI_RUNTIME_ORIGIN:'https://production.example'},{...env,OPENROUTER_MODEL:'another/model'},{...env,AI_TEST_WINDOW_ID:'other'}])assert.equal(testWindowCurrent(e,record,now),false);
});
test('provider approval binds exact runtime key and server-only request scope',async()=>{
 const r={...record,keyHash:await sha256('synthetic-key')};
 assert.equal(await testWindowAllowsProvider(env,r),true);
 assert.equal(await testWindowAllowsProvider({...env,OPENROUTER_API_KEY:'different-key'},r),false);
 assert.equal(await testWindowAllowsProvider({...env,AI_RUNTIME_TEST_SCOPE:false},r),false);
});
test('only exact synthetic prompts and isolated manager scope are accepted; no personal-data test flag',async()=>{
 const r={...record,questionHashes:[await sha256('synthetic question')]};const staff={id:'owner',role:'manager'},input={question:'synthetic question'};
 assert.equal(await testWindowAllowsInput(env,staff,input,r),true);
 for(const x of [{...input,question:'real customer data'},{...input,customerId:'real'},{...input,productIds:['real']},{...input,consultationId:'previous-real'},{...input,visionProposalId:'image'}])assert.equal(await testWindowAllowsInput(env,staff,x,r),false);
 assert.equal(await testWindowAllowsInput(env,{...staff,role:'employee'},input,r),false);
 assert.equal(await testWindowAllowsInput(env,{...staff,id:'someone'},input,r),false);
});
test('guarded transport sends disabled plugins, records actual native tool receipt and rechecks expiry after authorization',async()=>{
 const {testWindowRecord:r}=await import('../src/provider-test-window.mjs');const before=structuredClone(r);
 const {guardedProviderTransport}=await import('../src/provider-dispatch.mjs');const {generateRouter}=await import('../src/openrouter.mjs');
 const key='synthetic-key';const receipts=[],calls=[];
 try{
 Object.assign(r,record,{keyHash:await sha256(key)});
 const f=async(url,o)=>{calls.push({url,o});if(url.endsWith('/key'))return Response.json({data:{limit:1,limit_remaining:1,usage:0,limit_reset:null,include_byok_in_limit:true,workspace_id:'test'}});if(url.includes('/byok?'))return Response.json({data:[],total_count:0});if(url.endsWith('/endpoints'))return Response.json({data:{id:env.OPENROUTER_MODEL,architecture:{output_modalities:['text']},endpoints:[{model_id:env.OPENROUTER_MODEL,context_length:10000,max_prompt_tokens:null,max_completion_tokens:2048,tag:'openai',supported_parameters:['tools','max_tokens'],pricing:{prompt:'0.0000004',completion:'0.0000016'}}]}});return Response.json({id:'gen-test',model:env.OPENROUTER_MODEL,usage:{cost:0.0001,prompt_tokens:100,completion_tokens:10},choices:[{finish_reason:'tool_calls',message:{tool_calls:[{id:'one',type:'function',function:{name:'lookup',arguments:'{}'}}]}}]});};
 const req={instructions:'synthetic',input:'synthetic',maxOutputTokens:256,tools:[{type:'function',function:{name:'lookup',parameters:{type:'object',properties:{}}}}]};
 const t=guardedProviderTransport(env,{cap:10000,authorize:async()=>true,fetcher:f,onReceipt:x=>receipts.push(x)});
 const out=await generateRouter(env,req,t);assert.equal(out.toolCalls[0].function.name,'lookup');
 const sent=JSON.parse(calls.find(c=>c.o.method==='POST').o.body);assert.deepEqual(sent.plugins,disabledTestPlugins);assert.equal(receipts[0].costMicro,100);assert.deepEqual(receipts[0].toolNames,['lookup']);
 const expired=guardedProviderTransport(env,{cap:10000,authorize:async()=>{r.enabled=false;return true;},fetcher:f});
 await assert.rejects(generateRouter(env,req,expired),/TEST_WINDOW_CLOSED/);assert.equal(calls.filter(c=>c.o.method==='POST').length,1);
 }finally{Object.keys(r).forEach(k=>delete r[k]);Object.assign(r,before);}
});
test('scoped failure diagnostics never expose arbitrary provider, database or credential messages',async()=>{
 const {scopedTestFailureCode}=await import('../src/provider-test-window.mjs');
 assert.equal(scopedTestFailureCode(Error('Incomplete router response')),'MODEL_OUTPUT_INCOMPLETE');
 for(const value of ['private secret',undefined,'D1_ERROR private customer text','constructor','toString'])assert.equal(scopedTestFailureCode({message:value}),'INTERNAL_OPERATION_FAILED');
});
test('owner-approved general test account accepts free-text questions without a customer while retaining isolation and expiry',async()=>{
 const s={id:'dev33-synthetic',role:'manager'},r={...record,generalStaffIds:[s.id]};
 for(const question of ['بشرتي حساسة ومش عارف إيش أعمل لها.','بشرتي دهنية أشتي لها كريم ترطيب.'])assert.equal(await testWindowAllowsInput(env,s,{question,productIds:[]},r),true);
 assert.equal(await testWindowAllowsInput(env,s,{question:'general',customerId:'another-customer'},r),false);
 assert.equal(await testWindowAllowsInput(env,{...s,id:'unknown'},{question:'general'},r),false);
 assert.equal(await testWindowAllowsInput(env,s,{question:'general'},{...r,expiresAt:'2000-01-01'}),false);
});
test('expired test approval is a budget gate, not a customer-consent error; no provider dispatch',async()=>{
 const {handleAdvisor}=await import('../src/advisor.mjs');const e={AI_ENABLED:'true',AI_PROVIDER:'openrouter',OPENROUTER_API_KEY:'synthetic',OPENROUTER_MODEL:'openai/gpt-4.1-mini',AI_REQUEST_RESERVE_MICRO:'900000',AI_TEST_WINDOW_ID:'unapproved',AI_RUNTIME_ORIGIN:'https://test.invalid'};
 const response=await handleAdvisor(new Request('https://test.invalid/v1/advisor',{method:'POST',body:JSON.stringify({question:'general'})}),e,{role:'manager',id:'dev33-synthetic'},()=>{assert.fail('must not dispatch');});
 assert.equal(response.status,429);assert.equal((await response.json()).code,'AI_TEST_AUTHORIZATION_UNAVAILABLE');
});
test('owner V3.5 grants exactly 24h to pure transport only without expanding the former one-hour authority',async()=>{
 const r={...record,authority:'OWNER_V3.5',baselineOnly:true,observedAt:new Date(now).toISOString(),expiresAt:new Date(now+86400000).toISOString(),keyHash:await sha256('synthetic-key'),generalStaffIds:['owner']};
 const e={...env,AI_BASELINE_REQUEST:true};assert.equal(testWindowCurrent(e,r,now+1),true);assert.equal(testWindowCurrent(e,r,now+86400000),false);assert.equal(testWindowCurrent(e,{...r,expiresAt:new Date(now+86400001).toISOString()},now),false);
 assert.equal(await testWindowAllowsProvider(e,r),true);assert.equal(await testWindowAllowsProvider(env,r),false);
 assert.equal(await testWindowAllowsInput(e,{id:'owner',role:'manager'},{question:'synthetic'},r),true);assert.equal(await testWindowAllowsInput(env,{id:'owner',role:'manager'},{question:'synthetic'},r),false);
});
