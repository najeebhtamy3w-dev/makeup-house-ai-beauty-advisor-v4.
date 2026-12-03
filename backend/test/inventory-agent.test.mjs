import test from 'node:test';
import assert from 'node:assert/strict';
import {sqliteFixture} from '../test-support/sqlite.mjs';
import {runAgentLoop} from '../src/agent-loop.mjs';
import {availableSemanticTools,executeSemanticTool} from '../src/semantic-tools.mjs';
import {inventoryResultSafe} from '../src/inventory.mjs';
function fixture(){const {DB,sqlite}=sqliteFixture();sqlite.exec("INSERT INTO staff VALUES('m','manager',1); INSERT INTO products(id,name,review_status) VALUES('p','Product','verified'); INSERT INTO inventory_batches(id,product_id,label,quantity,expires_on,product_revision,updated_by) VALUES('lot','p','LOT',1000000,'2099-12-31',1,'m');");return {DB,sqlite,OPENROUTER_API_KEY:'synthetic',OPENROUTER_MODEL:'synthetic',AI_INVENTORY_TOOLS_ENABLED:'true'};}
const call={id:'stock',type:'function',function:{name:'check_local_availability',arguments:'{"productId":"p"}'}};
const request={instructions:'Synthetic tool contract test',input:'Check stock',maxOutputTokens:128};
const scope={products:[{id:'p',revision:1}]};
test('stock tool is hidden until explicitly enabled and cannot be fabricated while hidden',async()=>{
 assert.ok(!availableSemanticTools({}).some(t=>t.function.name===call.function.name));assert.ok(availableSemanticTools({AI_INVENTORY_TOOLS_ENABLED:'true'},scope).some(t=>t.function.name===call.function.name));
 const env=fixture();delete env.AI_INVENTORY_TOOLS_ENABLED;await assert.rejects(runAgentLoop(env,request,{scope,authorize:async()=>true,capMicro:100,fetcher:async()=>Response.json({usage:{cost:0},choices:[{finish_reason:'tool_calls',message:{tool_calls:[call]}}]})}),/Tool not authorized/);
});
test('inventory tool is selected-product scoped and rejects stale identities',async()=>{
 const env=fixture();await assert.rejects(executeSemanticTool(env.DB,call,scope),/Invalid inventory scope/);
 await assert.rejects(executeSemanticTool(env.DB,call,{products:[],inventoryEnabled:true}),/not selected/);
 env.sqlite.exec("UPDATE products SET revision=2 WHERE id='p'");await assert.rejects(executeSemanticTool(env.DB,call,{...scope,inventoryEnabled:true}),/changed/);
});
test('agent executes actual SQL inventory tool and returns typed authoritative sidecar',async()=>{
 const env=fixture(),bodies=[];
 const fetcher=async(_,options)=>{bodies.push(JSON.parse(options.body));return Response.json({usage:{cost:0.00001},choices:[bodies.length===1?{finish_reason:'tool_calls',message:{tool_calls:[call]}}:{finish_reason:'stop',message:{content:'See availability panel'}}]});};
 const result=await runAgentLoop(env,request,{scope,authorize:async()=>true,capMicro:100,fetcher});
 assert.equal(result.actualMicro,20);assert.equal(result.availability.length,1);assert.equal(result.availability[0].availableQuantity,1000000);assert.equal(result.availability[0].nearestExpiry,'2099-12-31');assert.ok(inventoryResultSafe(result.availability[0]));
 const context=JSON.parse(bodies[1].messages.at(-1).content);assert.equal(context.productId,'p');assert.equal(context.status,'available');
 assert.ok(!inventoryResultSafe({...context,status:'unavailable'}));assert.ok(!inventoryResultSafe({...context,nearestExpiry:null}));assert.ok(!inventoryResultSafe({...context,phone:'777123456'}));assert.ok(!inventoryResultSafe({...context,nearestExpiry:'private text'}));
});
test('withdrawn authorization prevents inventory execution after model returns tools',async()=>{
 const env=fixture();let checks=0,cloudCalls=0;
 await assert.rejects(runAgentLoop(env,request,{scope,authorize:async()=>++checks===1,capMicro:100,fetcher:async()=>{cloudCalls++;env.DB.prepare=()=>{throw Error('must not query after withdrawal');};return Response.json({usage:{cost:0},choices:[{finish_reason:'tool_calls',message:{tool_calls:[call]}}]});}}),/authorization denied/);assert.equal(cloudCalls,1);
});
