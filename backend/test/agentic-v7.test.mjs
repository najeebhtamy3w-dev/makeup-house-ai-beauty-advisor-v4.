import test from 'node:test';
import assert from 'node:assert/strict';
import {handleAdvisor} from '../src/advisor.mjs';
import {runAgentLoop} from '../src/agent-loop.mjs';
import {availableSemanticTools,executeSemanticTool} from '../src/semantic-tools.mjs';
import {sqliteFixture} from '../test-support/sqlite.mjs';

const actor={id:'m',role:'manager'};
function fixture(turns=[],selection='[]'){
 const {sqlite,DB}=sqliteFixture();
 sqlite.exec("INSERT INTO staff VALUES('m','manager',1),('o','manager',1); INSERT INTO products(id,name,review_status,ingredients_json) VALUES('p','مرطب أول','verified','[\"Glycerin\"]'),('q','منظف ثانٍ','verified','[]');");
 sqlite.prepare("INSERT INTO consultations(id,staff_id,product_ids_json) VALUES('s','m',?),('foreign','o','[]')").run(selection);
 const insert=sqlite.prepare("INSERT INTO messages(id,consultation_id,role,body) VALUES(?,'s',?,?)");
 turns.forEach(([role,body],i)=>insert.run('m'+i,role,body));
 sqlite.prepare('INSERT INTO ai_budget(month,limit_micro) VALUES(?,100000)').run(new Date().toISOString().slice(0,7));
 const env={DB,AI_ENABLED:'true',AI_PROVIDER:'openrouter',OPENROUTER_API_KEY:'fixture',OPENROUTER_MODEL:'fixture',AI_REQUEST_RESERVE_MICRO:'1000',AI_AGENT_TOOLS_ENABLED:'true'};
 const call=(question,fetcher,extra={})=>handleAdvisor(new Request('https://test/v1/advisor',{method:'POST',body:JSON.stringify({consultationId:'s',question,...extra})}),env,actor,fetcher);
 return {sqlite,DB,env,call};
}
const response=(value={kind:'advice',answer:'إرشاد تجميلي عام للاختبار',claims:[],limitations:[]})=>Response.json({usage:{cost:0.00001},choices:[{finish_reason:'stop',message:{content:JSON.stringify(value)}}]});
const tool=(id,name,args)=>({id,type:'function',function:{name,arguments:JSON.stringify(args)}});
test('a short Yemeni/Arabic follow-up anchors the immediately preceding question and report, not a foreign session',async()=>{
 const f=fixture([['user','يتساقط شعري'],['assistant',JSON.stringify({kind:'clarification',answer:'هل التساقط تدريجي أم مفاجئ؟',claims:[],limitations:[]})]]);
 try{
  let sent;
  const fetcher=async(_,o)=>{sent=JSON.parse(o.body);return response();};
  assert.equal((await f.call('مفاجئ',fetcher,{consultationId:'foreign'})).status,404);assert.equal(sent,undefined);
  assert.equal((await f.call('مفاجئ',fetcher)).status,200);
  const input=JSON.parse(sent.messages[1].content);
  assert.deepEqual(input.dialogueFocus.followUp,{assistantQuestionTurn:1,precedingUserTurn:0,ambiguous:false});
  assert.match(input.history[0].body,/يتساقط شعري/);
 }finally{f.sqlite.close();}
});
test('latest user correction drives focused specialists and tool order without discarding historical turns',async()=>{
 const f=fixture([['user','أيش حالة المخزون؟'],['assistant','هذا سؤال مختلف'],['user','بشرتي دهنية'],['user','لا، قصدي الجبهة بس والخدود ناشفة']]);
 try{
  let sent;assert.equal((await f.call('ذلحين أيش يناسبني؟',async(_,o)=>{sent=JSON.parse(o.body);return response();})).status,200);
  const input=JSON.parse(sent.messages[1].content);
  assert.equal(input.dialogueFocus.latestCorrectionTurn,3);
  assert.ok(input.dialogueFocus.specialties.includes('skin'));
  assert.ok(!input.dialogueFocus.specialties.includes('inventory'));
  assert.equal(input.history.length,4);
  assert.equal(sent.tools[0].function.name,'lookup_verified_ingredient');
 }finally{f.sqlite.close();}
});
test('explicit Yemeni topic switch drops the old product and old specialty scope',async()=>{
 const f=fixture([['user','شعري يتساقط'],['assistant','هل حدث فجأة؟']],'["p"]');
 try{
  let ctx;
  assert.equal((await f.call('خلّينا بموضوع ثاني: بشرتي ناشفة',async(_,o)=>{ctx=JSON.parse(JSON.parse(o.body).messages[1].content);return response();})).status,200);
  assert.deepEqual(ctx.products,[]);assert.deepEqual(ctx.history,[]);
  assert.ok(ctx.dialogueFocus.specialties.includes('skin'));assert.ok(!ctx.dialogueFocus.specialties.includes('hair'));
 }finally{f.sqlite.close();}
});
test('explicit rejection of inherited product asks for selection locally; a different explicit selection is honored',async()=>{
 const f=fixture([],'["p"]');
 try{
  let sent=0;
  const corrected=await f.call('مش هذا المنتج، الثاني الذي صورته قبل',async()=>{sent++;return response();},{productIds:['p']});
  assert.equal(corrected.status,200);const body=await corrected.json();assert.equal(body.kind,'clarification');assert.deepEqual(body.productIds,[]);
  assert.equal(sent,0);assert.equal(f.sqlite.prepare("SELECT product_ids_json FROM consultations WHERE id='s'").get().product_ids_json,'[]');
  assert.equal(f.sqlite.prepare('SELECT spent,reserved FROM ai_budget').get().spent,0);
  const next=await f.call('هذا اختياري بعد التصحيح',async(_,options)=>{sent++;const ctx=JSON.parse(JSON.parse(options.body).messages[1].content);assert.deepEqual(ctx.products.map(p=>p.id),['q']);return response();},{productIds:['q']});
  assert.equal(next.status,200);assert.equal(sent,1);
 }finally{f.sqlite.close();}
});
test('native Product Intelligence returns only confirmed revision-bound catalog identity',async()=>{
 const f=fixture([],'["p"]');
 try{
  assert.ok(!availableSemanticTools(f.env,{}).some(t=>t.function.name==='read_confirmed_product'));
  let rounds=0;
  const result=await f.call('أشتي أتأكد من اسم المنتج ومكوناته',async(_,o)=>{
   const body=JSON.parse(o.body);rounds++;
   if(rounds===1){
    assert.ok(body.tools.some(t=>t.function.name==='read_confirmed_product'));
    return Response.json({usage:{cost:0.00001},choices:[{finish_reason:'tool_calls',message:{tool_calls:[tool('identity','read_confirmed_product',{productId:'p'})]}}]});
   }
   const record=JSON.parse(body.messages.at(-1).content);
   assert.equal(record.product.revision,1);assert.equal(record.product.id,'p');
   assert.deepEqual(record.ingredients,['Glycerin']);assert.ok(!Object.hasOwn(record.product,'customerId'));
   return response();
  });
  assert.equal(result.status,200);assert.equal(rounds,2);
  await assert.rejects(executeSemanticTool(f.DB,tool('other','read_confirmed_product',{productId:'q'}),{products:[{id:'p',revision:1,review_status:'verified'}]}),/not selected/);
 }finally{f.sqlite.close();}
});
test('equivalent repeated tool calls execute once, with a response paired to each native ID',async()=>{
 let reads=0,rounds=0;
 const DB={prepare(){reads++;return {bind(){return {all:async()=>({results:[{id:'p',name:'مرطب'}]})};}};}};
 const result=await runAgentLoop({DB,OPENROUTER_API_KEY:'fixture',OPENROUTER_MODEL:'fixture'},{instructions:'Test',input:'أشتي أشوف المرطب',maxOutputTokens:100},{authorize:async()=>true,capMicro:100,fetcher:async(_,o)=>{
  if(++rounds===1)return Response.json({usage:{cost:0.00001},choices:[{finish_reason:'tool_calls',message:{tool_calls:[tool('a','search_verified_products',{query:'مرطب'}),tool('b','search_verified_products',{query:'  مرطب '})]}}]});
  const replies=JSON.parse(o.body).messages.filter(m=>m.role==='tool');assert.deepEqual(replies.map(m=>m.tool_call_id),['a','b']);assert.equal(replies[0].content,replies[1].content);return response();
 }});
 assert.equal(reads,1);assert.equal(result.actualMicro,20);
});

test('selected catalog identity cannot carry ungrounded claims through response prose, while general guidance survives',async()=>{
 const f=fixture([],'["p"]');
 try{
  const outcome=await f.call('أشتي أراجع الأدلة للمنتج',async()=>response({
   kind:'advice',answer:'مرطب أول يضمن نتيجة فورية',claims:[],limitations:['مرطب أول آمن لكل الناس']
  }));
  assert.equal(outcome.status,200);const body=await outcome.json();
  assert.ok(!JSON.stringify(body).includes('يضمن نتيجة فورية'));
  assert.ok(!JSON.stringify(body).includes('آمن لكل الناس'));
  assert.equal((await f.call('كيف أفهم ملصق المكونات بشكل عام؟',async()=>response(),{productIds:[]})).status,200);
  const saved=JSON.parse(f.sqlite.prepare("SELECT body FROM messages WHERE role='assistant' ORDER BY rowid DESC LIMIT 1").get().body);
  assert.equal(saved.answer,'إرشاد تجميلي عام للاختبار');
 }finally{f.sqlite.close();}
});
test('the database already retains a reviewable unconfirmed reservation at dispatch',async()=>{
 const f=fixture();
 try{
  let atDispatch;
  const r=await f.call('ذلحين أشتي أعرف عن العناية العامة',async()=>{
   atDispatch={...f.sqlite.prepare('SELECT status,actual_micro FROM ai_requests').get(),...f.sqlite.prepare('SELECT spent,reserved FROM ai_budget').get()};
   throw new Error('synthetic interruption');
  });
  assert.equal(r.status,503);
  assert.deepEqual(atDispatch,{status:'uncertain',actual_micro:null,spent:0,reserved:1000});
  assert.equal(f.sqlite.prepare('SELECT status FROM ai_requests').get().status,'uncertain');
 }finally{f.sqlite.close();}
});
test('a short reply to two explicit questions marks its reference as ambiguous',async()=>{
 const f=fixture([['user','فروة الرأس جافة'],['assistant','متى بدأ الجفاف؟ وهل غيرت الشامبو؟']]);
 try{
  let context;
  const r=await f.call('أيوه',async(_,options)=>{
   context=JSON.parse(JSON.parse(options.body).messages[1].content);
   return response({kind:'clarification',answer:'هل تقصد تغيير الشامبو؟',claims:[],limitations:[]});
  });
  assert.equal(r.status,200);
  assert.equal(context.dialogueFocus.followUp.ambiguous,true);
 }finally{f.sqlite.close();}
});

test('a newer selection made during an older rejection is not cleared or written over',async()=>{
 const f=fixture([],'["p"]');
 try{
  let changed=false;
  const wrapped={...f.DB,prepare(sql){
   const stmt=f.DB.prepare(sql);return {...stmt,bind(...args){return {...stmt.bind(...args),selectionWrite:sql.startsWith('UPDATE consultations SET product_ids_json')};}};
  },batch:async stmts=>{
   if(!changed&&stmts.some(s=>s.selectionWrite)){
    changed=true;f.sqlite.exec(`UPDATE consultations SET product_ids_json='["q"]' WHERE id='s'`);
   }
   return f.DB.batch(stmts);
  }};
  const req=new Request('https://test/v1/advisor',{method:'POST',body:JSON.stringify({consultationId:'s',question:'مش هذا المنتج، الثاني الذي صورته قبل'})});
  const result=await handleAdvisor(req,{...f.env,DB:wrapped},actor,async()=>assert.fail('local clarification must not call provider'));
  assert.equal(result.status,409);assert.equal(changed,true);
  assert.equal(f.sqlite.prepare("SELECT product_ids_json FROM consultations WHERE id='s'").get().product_ids_json,'["q"]');
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS n FROM messages').get().n,0);
 }finally{f.sqlite.close();}
});
