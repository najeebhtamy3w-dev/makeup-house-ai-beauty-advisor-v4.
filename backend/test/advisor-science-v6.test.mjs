import test from 'node:test';
import assert from 'node:assert/strict';
import {handleAdvisor} from '../src/advisor.mjs';
import {sqliteFixture} from '../test-support/sqlite.mjs';
function fixture(){
 const {sqlite,DB}=sqliteFixture();
 sqlite.exec(`INSERT INTO staff VALUES('m','manager',1);
 INSERT INTO products(id,name,review_status,ingredients_json) VALUES('p','مرطب اختبار','verified','["Glycerin","Niacinamide"]');
 INSERT INTO ingredient_knowledge(id,inci_name,normalized_name,source_url,facts_json,review_status) VALUES
 ('g','Glycerin','glycerin','https://example.org/a','{}','verified'),('n','Niacinamide','niacinamide','https://example.org/b','{}','verified');
 INSERT INTO ingredient_interactions(id,ingredient_a,ingredient_b,precaution,source_url,review_status) VALUES
 ('rule','g','n','تحذير اصطناعي للتحقق من الحوكمة، ليس ادعاءً طبيًا','https://example.org/rule','verified');`);
 sqlite.prepare('INSERT INTO ai_budget(month,limit_micro) VALUES(?,100000)').run(new Date().toISOString().slice(0,7));
 const env={DB,AI_ENABLED:'true',AI_PROVIDER:'openrouter',OPENROUTER_API_KEY:'fixture',OPENROUTER_MODEL:'fixture',AI_REQUEST_RESERVE_MICRO:'1000'};
 const request=(products,transport,extra={})=>handleAdvisor(new Request('https://test/v1/advisor',{method:'POST',body:JSON.stringify({question:'ذلحين أشتي أتأكد من التحذير، مش معنى كذا أن التركيبة آمنة',productIds:products})}),{...env,...extra},{id:'m',role:'manager'},transport);
 return {sqlite,request};
}
const advice=()=>Response.json({usage:{cost:0.00001},choices:[{finish_reason:'stop',message:{content:JSON.stringify({kind:'advice',answer:'توصية اصطناعية للنموذج',claims:[],limitations:[]})}}]});
test('a reviewed precaution in selected products gates central recommendation and persistence',async()=>{
 const f=fixture();try{
  const result=await f.request(['p'],advice);
  const body=await result.json();
  assert.equal(result.status,200);assert.equal(body.kind,'clarification');assert.ok(!body.answer.includes('توصية اصطناعية'));
  const saved=JSON.parse(f.sqlite.prepare("SELECT body FROM messages WHERE role='assistant'").get().body);
  assert.equal(saved.kind,'clarification');
 }finally{f.sqlite.close();}
});
test('a reviewed precaution discovered by a native tool gates central synthesis even without selected products',async()=>{
 const f=fixture();try{
  let calls=0;
  const result=await f.request([],async(_,options)=>{
   if(++calls===1)return Response.json({usage:{cost:0.00001},choices:[{finish_reason:'tool_calls',message:{tool_calls:[{id:'rule-test',type:'function',function:{name:'check_ingredient_interactions',arguments:JSON.stringify({names:['Glycerin','Niacinamide']})}}]}}]});
   const sent=JSON.parse(options.body);
   assert.equal(JSON.parse(sent.messages.at(-1).content).status,'precautions_found');
   return advice();
  },{AI_AGENT_TOOLS_ENABLED:'true'});
  assert.equal(calls,2);
  assert.equal(result.status,200);
  const body=await result.json();
  assert.equal(body.kind,'clarification');assert.ok(!body.answer.includes('توصية اصطناعية'));
  assert.equal(f.sqlite.prepare('SELECT spent FROM ai_budget').get().spent,20);
 }finally{f.sqlite.close();}
});
