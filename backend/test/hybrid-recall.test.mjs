import test from 'node:test';
import assert from 'node:assert/strict';
import {hybridRecall} from '../src/hybrid-recall.mjs';
const user=body=>({role:'user',body});
test('semantic recall finds a relevant turn without lexical overlap',async()=>{
 const turns=[user('تساقط الشعر'),user('لون الأظافر'),user('مرحبا')];
 const recalled=await hybridRecall('فقدان الخصل',turns,{recentCount:1,embed:async()=>({model:'m',vectors:[[1,0],[0,1],[1,0]]})});
 assert.deepEqual(recalled,[user('تساقط الشعر')]);
});
test('topic reset prevents embedding calls',async()=>{assert.deepEqual(await hybridRecall('موضوع جديد',[user('قديم')],{embed:()=>assert.fail()}),[]);});
test('without embedding provider preserves lexical recall',async()=>{assert.deepEqual(await hybridRecall('الشعر',[user('الشعر'),user('مرحبا')],{recentCount:1}),[user('الشعر')]);});
test('embedding errors propagate instead of concealing cost failures',async()=>{await assert.rejects(hybridRecall('سؤال',[user('قديم'),user('حديث')],{recentCount:1,embed:async()=>{throw Error('settlement');}}),/settlement/);});

const assistant=body=>({role:'assistant',body});
const filler=Array.from({length:18},(_,i)=>[
 user('راجعنا لون العبوة رقم '+(i+1)),
 assistant('تمت مراجعة وصف العبوة')
]).flat();
const recent=Array.from({length:6},(_,i)=>[
 user('ذلحين راجعنا شكل الغطاء رقم '+(i+1)),
 assistant('تمت المراجعة')
]).flat();
const original='بشرتي دهنية طول اليوم';
const correction='لا، قصدي بشرتي دهنية في الجبهة بس، مش في الخدين';
const question='ذلحين أشتي أرجع لوصف بشرتي: متى قلت لك إنها دهنية؟';

test('adding embeddings does not erase older Arabic lexical hits from a full batch',async()=>{
 const turns=[user(original),user(correction),...filler,...recent];
 const expected=[user(original),user(correction)];
 assert.deepEqual(await hybridRecall(question,turns),expected);
 let batches=0;
 const recalled=await hybridRecall(question,turns,{embed:async texts=>{
  batches++;
  assert.equal(texts.length,16);
  // Make unrelated turns semantically dissimilar. The lexical channel must still contribute.
  return {model:'fixture',vectors:texts.map((_,i)=>i===0?[1,0]:[0,1])};
 }});
 assert.equal(batches,1);
 assert.deepEqual(recalled,expected);
});

test('bounded hybrid batch keeps a synonym candidate and a redacted explicit correction, not the previous topic',async()=>{
 const previous='بشرتي دهنية وكنت أتكلم عن منتج قديم';
 const paraphrase='اللمعة الزايدة تتركز هنا فوق العينين';
 const contact='700123456';
 const amended=correction+' للتواصل '+contact;
 const safe=correction+' للتواصل [number removed]';
 const turns=[user(previous),user('نشتي نتكلم عن البشرة من جديد'),user(amended),
  ...filler,assistant(correction),user(amended),user(paraphrase),...recent];
 const expected=[user(safe),user(paraphrase)];
 let sent;
 const recalled=await hybridRecall(question,turns,{embed:async texts=>{
  sent=texts;
  return {model:'fixture',vectors:texts.map((t,i)=>i===0||t===paraphrase?[1,0]:[0,1])};
 }});
 assert.deepEqual(recalled,expected);
 assert.equal(sent.length,16);
 assert.equal(sent.filter(t=>t===safe).length,1);
 assert.ok(sent.every(t=>!t.includes(contact)&&t!==previous&&!t.includes('شكل الغطاء')));
});

test('real advisor context includes the older correction before generation (local SQLite and injected transport)',async()=>{
 const {sqliteFixture}=await import('../test-support/sqlite.mjs');
 const {handleAdvisor}=await import('../src/advisor.mjs');
 const {sqlite,DB}=sqliteFixture();
 try{
  sqlite.exec("INSERT INTO staff VALUES('staff-synthetic','employee',1); INSERT INTO consultations(id,staff_id,product_ids_json) VALUES('session-synthetic','staff-synthetic','[]');");
  sqlite.prepare('INSERT INTO ai_budget(month,limit_micro) VALUES(?,100000)').run(new Date().toISOString().slice(0,7));
  const insert=sqlite.prepare('INSERT INTO messages(id,consultation_id,role,body) VALUES(?,?,?,?)');
  [user(original),user(correction),...filler,...recent].forEach(({role,body},i)=>insert.run('fixture-'+i,'session-synthetic',role,body));
  let context;
  const calls=[];
  const transport=async(url,opts)=>{
   calls.push(url);
   const body=JSON.parse(opts.body);
   if(url==='https://openrouter.ai/api/v1/embeddings'){
    assert.equal(body.input.length,16);
    return Response.json({model:'fixture-vector',data:body.input.map((_,index)=>({index,embedding:index===0?[1,0]:[0,1]})),usage:{cost:0}});
   }
   assert.equal(url,'https://openrouter.ai/api/v1/chat/completions');
   context=JSON.parse(body.messages[1].content);
   return Response.json({model:'fixture-chat',choices:[{finish_reason:'stop',message:{content:JSON.stringify({kind:'clarification',answer:'سؤال توضيحي للاختبار',claims:[],limitations:[]})}}],usage:{cost:0}});
  };
  const result=await handleAdvisor(new Request('https://test/v1/advisor',{method:'POST',body:JSON.stringify({question,consultationId:'session-synthetic'})}),{
   DB,AI_ENABLED:'true',AI_PROVIDER:'openrouter',OPENROUTER_API_KEY:'fixture-not-a-key',OPENROUTER_MODEL:'fixture-chat',
   AI_REQUEST_RESERVE_MICRO:'1000',AI_EMBEDDING_RESERVE_MICRO:'500',AI_EMBEDDINGS_ENABLED:'true',
   OPENROUTER_EMBEDDING_MODEL:'fixture-vector',AI_CONVERSATION_RECALL_ENABLED:'true'
  },{id:'staff-synthetic',role:'employee'},transport);
  const resultBody=await result.json();
  assert.equal(result.status,200,JSON.stringify(resultBody));
  assert.equal(calls.length,2);
  assert.deepEqual(context.history,recent);
  assert.deepEqual(context.recalledEarlierUserTurns,[user(original),user(correction)]);
 }finally{sqlite.close();}
});

test('blocked embedding dispatch retains lexical correction without concealing unknown cost',async()=>{
 const {ProviderDispatchBlocked}=await import('../src/provider-dispatch.mjs');
 const question='ما الذي يناسب بشرتي الحساسة للعطر؟';
 const turns=[user('بشرتي حساسة للعطر'),user('تصحيح: بشرتي حساسة للعطر'),user('تابع')];
 const options={recentCount:1};
 const lexical=await hybridRecall(question,turns,options);
 assert.ok(lexical.some(turn=>turn.body.includes('تصحيح')));
 let attempted=0;
 const embed=async()=>{attempted++;throw new ProviderDispatchBlocked('PROVIDER_MODALITY_PRICING_UNVERIFIED');};
 assert.deepEqual(await hybridRecall(question,turns,{...options,embed}),lexical);
 assert.equal(attempted,1);
});
