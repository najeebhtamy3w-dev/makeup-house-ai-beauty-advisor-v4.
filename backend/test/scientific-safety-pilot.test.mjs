import test from 'node:test';
import assert from 'node:assert/strict';
import {sqliteFixture} from '../test-support/sqlite.mjs';
import {publicationFlags} from '../src/research.mjs';
import {executeSemanticTool,researchToolResultSafe} from '../src/semantic-tools.mjs';
import {runAgentLoop} from '../src/agent-loop.mjs';

const tool=(id,name,args)=>({id,type:'function',function:{name,arguments:JSON.stringify(args)}});
const research=tool('paper','search_scientific_literature',{query:'skin barrier review'});
const interactions=(id,names)=>tool(id,'check_ingredient_interactions',{names});
const record=(type)=>({pubType:'Journal Article',commentCorrectionList:{commentCorrection:[{type}]}});
const works=()=>Response.json({resultList:{result:[
 {id:'101',source:'MED',title:'Synthetic withdrawn headline',abstractText:'Synthetic withdrawn argument',pubType:'Retracted Publication'},
 {id:'102',source:'MED',title:'Synthetic current headline',abstractText:'Synthetic current abstract',pubType:'Journal Article'}
]}});
test('structured publication links detect concern and retraction without treating errata as quarantine',()=>{
 for(const type of ['Retraction in','Retraction of','Expression of concern in','ExpressionOfConcernFor','Retracted and republished in']){
  assert.deepEqual(publicationFlags(record(type)),{retractionStatus:'flagged',reviewStatus:'quarantined'},type);
 }
 for(const type of ['Erratum in','Comment on','Update of',null]){
  assert.deepEqual(publicationFlags(record(type)),{retractionStatus:'not_checked',reviewStatus:'unreviewed'});
 }
});

test('quarantined papers reach the model as a source-linked warning, never as evidence prose',async()=>{
 const output=await executeSemanticTool(null,research,{researchEnabled:true,fetcher:works});
 const [flagged,normal]=output.results;
 assert.equal(flagged.reviewStatus,'quarantined');
 assert.equal(flagged.sourceUrl,'https://europepmc.org/article/MED/101');
 assert.equal(flagged.abstractExcerpt,null);
 assert.ok(!JSON.stringify(flagged).includes('Synthetic withdrawn'));
 assert.equal(normal.abstractExcerpt,'Synthetic current abstract');
 assert.ok(researchToolResultSafe(output));
 assert.equal(researchToolResultSafe({...output,results:[{...flagged,abstractExcerpt:'Synthetic unreviewed text'}]}),false);
});

function fixture(){
 const {sqlite,DB}=sqliteFixture();
 const ingredient=sqlite.prepare("INSERT INTO ingredient_knowledge(id,inci_name,normalized_name,source_url,facts_json,review_status) VALUES(?,?,?,'https://example.test/ingredient','{}','verified')");
 const rule=sqlite.prepare("INSERT INTO ingredient_interactions(id,ingredient_a,ingredient_b,precaution,source_url,review_status) VALUES(?,?,?,?,'https://example.test/precaution','verified')");
 const product=sqlite.prepare("INSERT INTO products(id,name,review_status) VALUES(?,?,'verified')");
 for(const [i,suffix] of ['alpha','bravo','charlie','delta','echo','foxtrot'].entries()){
  ingredient.run('i'+i+'a','ingredient '+suffix+' first','ingredient '+suffix+' first');
  ingredient.run('i'+i+'b','ingredient '+suffix+' last','ingredient '+suffix+' last');
  rule.run('rule'+i,'i'+i+'a','i'+i+'b','تحذير مسجّل للاختبار، لا يُعد نصيحة. '.repeat(67));
 }
 for(const letter of ['باء','جيم','دال']){
  product.run('product-'+letter,letter+' مرطب تجريبي '.repeat(210));
 }
 return {sqlite,DB};
}
const scopeFor=(DB)=>({DB,OPENROUTER_API_KEY:'fixture',OPENROUTER_MODEL:'fixture'});
const req={instructions:'Contract test',input:'لا، قصدي أشتي أتأكد من التحذير قبل ما نرجع لاختيار المرطب',maxOutputTokens:100};
const pair=suffix=>['ingredient '+suffix+' first','ingredient '+suffix+' last'];
const message=tool_calls=>Response.json({usage:{cost:0.00001},choices:[{finish_reason:'tool_calls',message:{tool_calls}}]});
const finish=()=>Response.json({usage:{cost:0.00001},choices:[{finish_reason:'stop',message:{content:'يلزم مراجعة التحذير'}}]});

test('an overlong real SQLite precaution retains the safety flag without fragmenting the record',async()=>{
 const f=fixture();
 try{
  f.sqlite.prepare("UPDATE ingredient_interactions SET precaution=? WHERE id='rule0'").run('تحذير '.repeat(700));
  const result=await executeSemanticTool(f.DB,interactions('oversize',pair('alpha')));
  assert.equal(result.status,'precautions_found');
  assert.equal(result.truncated,true);
  assert.deepEqual(result.precautions,[]);
  assert.ok(JSON.stringify(result).length<3000);
 }finally{f.sqlite.close();}
});

test('older verified precaution survives tighter context than newer catalog results',async()=>{
 const f=fixture();
 try{
  let stage=0;
  const result=await runAgentLoop(scopeFor(f.DB),req,{authorize:async()=>true,capMicro:100,maxCalls:3,perCallReserveMicro:30,fetcher:async(_,opts)=>{
   const body=JSON.parse(opts.body);stage++;
   if(stage===1)return message([interactions('old-warning',pair('alpha')),tool('catalog-b','search_verified_products',{query:'باء'})]);
   if(stage===2)return message([tool('catalog-c','search_verified_products',{query:'جيم'}),tool('catalog-d','search_verified_products',{query:'دال'})]);
   const records=Object.fromEntries(body.messages.filter(m=>m.role==='tool').map(m=>[m.tool_call_id,JSON.parse(m.content)]));
   assert.equal(records['old-warning'].status,'precautions_found');
   assert.ok(Object.values(records).some(r=>r.status==='omitted_context_limit'));
   assert.ok(JSON.stringify(body.messages.slice(2)).length<=12000);
   return finish();
  }});
  assert.equal(result.actualMicro,30);
  assert.equal(stage,3);
 }finally{f.sqlite.close();}
});

test('does not synthesize a recommendation if mandatory precautions cannot all fit',async()=>{
 const f=fixture();
 try{
  const rounds=[['alpha','bravo'],['charlie','delta'],['echo','foxtrot']];
  let sent=0;
  await assert.rejects(runAgentLoop(scopeFor(f.DB),req,{authorize:async()=>true,capMicro:120,maxCalls:4,perCallReserveMicro:30,fetcher:async()=>{
   const round=rounds[sent++];
   return round?message(round.map(word=>interactions('warning-'+word,pair(word)))):finish();
  }}),/Critical tool context exceeds safe bound/);
  assert.equal(sent,2);
 }finally{f.sqlite.close();}
});
