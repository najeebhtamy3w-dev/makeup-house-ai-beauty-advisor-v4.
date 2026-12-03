import test from 'node:test';
import assert from 'node:assert/strict';
import {availableSemanticTools} from '../src/semantic-tools.mjs';
import {handleAdvisor} from '../src/advisor.mjs';
import {sqliteFixture} from '../test-support/sqlite.mjs';

const selectedOnly=['review_selected_product_evidence','compare_selected_products','check_local_availability','get_selected_knowledge_graph'];
const flags={AI_INVENTORY_TOOLS_ENABLED:'true',AI_CUSTOMER_MEMORY_ENABLED:'true'};
const names=(scope,env=flags)=>availableSemanticTools(env,scope).map(tool=>tool.function.name);
test('selected-product tools are advertised only when their prerequisites are present',()=>{
 assert.equal(names({}).some(n=>selectedOnly.includes(n)),false);
 const one=names({products:[{id:'p'}],evidenceIds:[]});
 assert.ok(one.includes('check_local_availability'));
 assert.ok(one.includes('get_selected_knowledge_graph'));
 assert.ok(!one.includes('compare_selected_products'));
 assert.ok(!one.includes('review_selected_product_evidence'));
 const pair=names({products:[{id:'p'},{id:'q'}],evidenceIds:['e']});
 assert.ok(selectedOnly.every(n=>pair.includes(n)));
 assert.ok(!names({products:[{id:'p'}],evidenceIds:[]},{}).includes('check_local_availability'));
});

test('Yemeni topic reset does not advertise tools for an old selection or expose another session',async()=>{
 const {sqlite,DB}=sqliteFixture();
 try{
  sqlite.exec(`INSERT INTO staff VALUES('employee-a','employee',1),('employee-b','employee',1);
   INSERT INTO consultations(id,staff_id,product_ids_json) VALUES('own','employee-a','["old"]'),('other','employee-b','["foreign"]');
   INSERT INTO messages(id,consultation_id,role,body) VALUES('a','own','user','هذا المنتج القديم'),('b','other','user','سياق عميل اصطناعي آخر');`);
  sqlite.prepare('INSERT INTO ai_budget(month,limit_micro) VALUES(?,10000)').run(new Date().toISOString().slice(0,7));
  const advisorEnv={...flags,DB,AI_ENABLED:'true',AI_PROVIDER:'openrouter',AI_AGENT_TOOLS_ENABLED:'true',OPENROUTER_API_KEY:'fixture',OPENROUTER_MODEL:'fixture',AI_REQUEST_RESERVE_MICRO:'1000'};
  const question='نشتي نتكلم عن ترطيب البشرة؛ لا، مش عن المنتج الأول';
  const call=id=>new Request('https://test/v1/advisor',{method:'POST',body:JSON.stringify({question,consultationId:id})});
  const requests=[];
  const transport=async(_,options)=>{
   requests.push(JSON.parse(options.body));
   return Response.json({usage:{cost:0},choices:[{finish_reason:'stop',message:{content:JSON.stringify({kind:'clarification',answer:'هل تريدين اختيار منتج جديد؟',claims:[],limitations:[]})}}]});
  };
  const staff={id:'employee-a',role:'employee'};
  assert.equal((await handleAdvisor(call('other'),advisorEnv,staff,transport)).status,404);
  assert.equal(requests.length,0);
  assert.equal((await handleAdvisor(call('own'),advisorEnv,staff,transport)).status,200);
  assert.equal(requests.length,1);
  const context=JSON.parse(requests[0].messages[1].content);
  assert.deepEqual(context.products,[]);
  assert.deepEqual(context.history,[]);
  assert.equal(context.question,question);
  const allowed=requests[0].tools.map(t=>t.function.name);
  assert.ok(allowed.includes('search_verified_products'));
  assert.ok(!allowed.includes('retrieve_customer_memory'));
  assert.ok(!allowed.some(n=>selectedOnly.includes(n)));
 }finally{sqlite.close();}
});
