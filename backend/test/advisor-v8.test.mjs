import test from 'node:test';
import assert from 'node:assert/strict';
import {handleAdvisor} from '../src/advisor.mjs';
import {handleVision} from '../src/vision.mjs';
import {runAgentLoop} from '../src/agent-loop.mjs';
import {sqliteFixture} from '../test-support/sqlite.mjs';
const manager={id:'m',role:'manager'};
const speech={kind:'advice',answer:'هذه مراجعة تجميلية مبدئية',claims:[],limitations:[]};
const response=value=>Response.json({usage:{cost:0.000015},choices:[{finish_reason:'stop',message:{content:JSON.stringify(value)}}]});
const call=(id,name,args)=>({id,type:'function',function:{name,arguments:JSON.stringify(args)}});
const tools=(...tool_calls)=>Response.json({usage:{cost:0.00001},choices:[{finish_reason:'tool_calls',message:{tool_calls}}]});
const routine={kind:'routine',title:'مسودة للمراجعة',period:'morning',steps:[{productId:'p',productRevision:1,instructions:'راجع الملصق مع المدير قبل الاعتماد',frequency:'تُستكمل بالمراجعة',evidenceIds:['proof']}],questions:[],warnings:[],limitations:[],claims:[]};
const extraction={identity:{name:'مرطب موسوم',brand:'Label',variant:null,size:null,barcode:'4006381333931'},ocrText:'PRIVATE TEST RAW OCR',ingredients:['Glycerin'],warnings:[],quality:{usable:true,issues:[]},uncertainties:[]};
function fixture(){
 const {sqlite,DB}=sqliteFixture();
 sqlite.exec(`INSERT INTO staff VALUES('m','manager',1),('other','manager',1),('employee','employee',1);
 INSERT INTO customers(id,name,phone,cloud_ai_consent,cosmetic_profile_json) VALUES
 ('customer','Synthetic','000000000','1','{"skin_type":"جافة","goals":"ترطيب","reported_sensitivities":"غير مذكورة","current_products":"لا يوجد"}'),
 ('different','Synthetic different','111111111','1','{}');
 INSERT INTO consultations(id,staff_id,customer_id,product_ids_json) VALUES
 ('own','m','customer','["p"]'),('other-session','m','different','["p"]'),('foreign','other','customer','["p"]'),('emp','employee',NULL,'["p"]');
 INSERT INTO products(id,name,brand,review_status,ingredients_json,barcode) VALUES
 ('p','مرطب موسوم','Label','verified','["Glycerin"]','4006381333931'),('q','منظف','Other','verified','["Niacinamide"]',NULL);
 INSERT INTO product_images(id,product_id,object_key) VALUES('i','p','products/p/i');
 INSERT INTO product_evidence(id,product_id,product_revision,source_url,claim,evidence_type,review_status) VALUES
 ('proof','p',1,'https://example.test/source','نص ملصق اصطناعي','label','verified');`);
 sqlite.prepare('INSERT INTO ai_budget(month,limit_micro) VALUES(?,1000000)').run(new Date().toISOString().slice(0,7));
 const pixels=new Uint8Array(40);pixels.set([137,80,78,71,13,10,26,10]);const view=new DataView(pixels.buffer);view.setUint32(8,13);pixels.set([73,72,68,82],12);view.setUint32(16,128);view.setUint32(20,128);
 const env={DB,AI_ENABLED:'true',AI_PROVIDER:'openrouter',OPENROUTER_API_KEY:'fixture',OPENROUTER_MODEL:'fixture',AI_REQUEST_RESERVE_MICRO:'1000',AI_AGENT_TOOLS_ENABLED:'true',AI_ROUTINE_GENERATION_ENABLED:'true',AI_VISION_ENABLED:'true',AI_CUSTOMER_MEMORY_ENABLED:'true',
 IMAGES:{get:async()=>({size:pixels.length,httpMetadata:{contentType:'image/png'},body:new Response(pixels).body})}};
 const ask=(question,send,fields={},actor=manager)=>handleAdvisor(new Request('https://test/v1/advisor',{method:'POST',body:JSON.stringify({consultationId:'own',question,...fields})}),env,actor,send);
 const vision=(path,body,actor=manager,send=visionTransport)=>{
  const url=new URL('https://test/v1/products/p/vision'+path);
  return handleVision(new Request(url,body?{method:'POST',body:JSON.stringify(body)}:{}),env,actor,url,send);
 };
 return {sqlite,DB,env,ask,vision};
}
const visionTransport=async url=>url.endsWith('/key')?Response.json({data:{limit:1,limit_remaining:1,usage:0,limit_reset:null,include_byok_in_limit:true}}):response(extraction);
const visionInput={requestId:'proposal',expectedRevision:1,imageIds:['i'],confirmedProductOnly:true};
const confirmation={expectedRevision:1,confirmed:true,product:{name:'مرطب موسوم',brand:'Label',variant:null,barcode:'4006381333931',ingredients:['Glycerin']}};
const mockedRoutine=(draft=routine)=>{let phase=0;return async(_,o)=>{
 const sent=JSON.parse(o.body);
 if(++phase===1){assert.ok(sent.tools.some(t=>t.function.name==='prepare_routine_review'));return tools(call('routine-review','prepare_routine_review',{period:'morning',productIds:['p']}));}
 const planning=JSON.parse(sent.messages.at(-1).content);
 assert.equal(planning.status,'ready_for_draft_review');assert.ok(planning.products.some(p=>p.id==='p'));
 return response({...speech,routine:draft});
};};
test('manager can receive a reviewed unsaved routine draft through the central route, without an extra model call',async()=>{
 const f=fixture();try{
  const result=await f.ask('أشتي مسودة روتين صباحي للترطيب',mockedRoutine());
  assert.equal(result.status,200);const body=await result.json();
  assert.equal(body.routinePreview.status,'human_confirmation_required');assert.deepEqual(body.routinePreview.result.steps,routine.steps);
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM routines').get().n,0);
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM ai_routine_proposals').get().n,0);
  assert.ok(!f.sqlite.prepare("SELECT body FROM messages WHERE role='assistant'").get().body.includes('routinePreview'));
  assert.equal(f.sqlite.prepare('SELECT spent FROM ai_budget').get().spent,25);
 }finally{f.sqlite.close();}
});
test('routine safety uses consented latest memory and reports unmet prerequisites instead of generating steps',async()=>{
 const f=fixture();try{
  f.sqlite.exec("INSERT INTO customer_memory(customer_id,staff_id,memory_key,value) VALUES('customer','m','reported_sensitivities','Glycerin'),('different','m','goals','ISOLATED OTHER GOAL')");
  let phase=0;
  const result=await f.ask('ذلحين أشتي أراجع روتين الصباح، مش اعتماد',async(_,o)=>{
   if(++phase===1)return tools(call('routine-review','prepare_routine_review',{period:'morning',productIds:['p']}));
   const context=JSON.parse(JSON.parse(o.body).messages.at(-1).content);
   assert.equal(context.status,'needs_clarification');assert.ok(context.missing.includes('clarify_memory_sensitivity_match'));
   assert.ok(!JSON.stringify(context).includes('ISOLATED OTHER GOAL'));
   return response({kind:'clarification',answer:'هل يمكن تأكيد الحساسية الحالية؟',claims:[],limitations:[]});
  });
  assert.equal(result.status,200);assert.equal((await result.json()).routinePreview,undefined);
 }finally{f.sqlite.close();}
});
test('without a valid routine tool result the model cannot hand off a plan; stale step revision also fails',async()=>{
 const f=fixture();try{
  assert.equal((await f.ask('أشتي روتين',async()=>response({...speech,routine}))).status,502);
  const stale={...routine,steps:[{...routine.steps[0],productRevision:2}]};
  assert.equal((await f.ask('أشتي روتين صباحي',mockedRoutine(stale))).status,502);
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM routines').get().n,0);
 }finally{f.sqlite.close();}
});
test('advisor uses only a session-bound, human confirmed and currently verified photo identity',async()=>{
 const f=fixture();try{
  assert.equal((await f.vision('',{...visionInput,consultationId:'own'})).status,201);
  assert.equal((await f.ask('هذا المنتج في الصورة',()=>assert.fail(),{visionProposalId:'proposal'})).status,409);
  assert.equal((await f.vision('/proposal/confirm?consultationId=own',confirmation)).status,200);
  assert.equal((await f.ask('هذا المنتج في الصورة',()=>assert.fail(),{visionProposalId:'proposal'})).status,409);
  f.sqlite.exec("UPDATE products SET review_status='verified' WHERE id='p'");
  let saw=false;
  const result=await f.ask('قارني بالذي صورته قبل',async(_,o)=>{
   saw=true;const input=JSON.parse(JSON.parse(o.body).messages[1].content);
   assert.deepEqual(input.products.map(p=>p.id),['p']);assert.equal(input.confirmedPhoto.productRevision,2);
   assert.equal(input.confirmedPhoto.barcodeMatchesCatalog,true);assert.equal(input.confirmedPhoto.labelTextWasExtracted,true);
   assert.ok(!JSON.stringify(input).includes('PRIVATE TEST RAW OCR'));assert.ok(!JSON.stringify(input).includes('4006381333931'));
   return response(speech);
  },{visionProposalId:'proposal'});
  assert.equal(result.status,200);assert.equal(saw,true);
  f.sqlite.exec("UPDATE products SET revision=3 WHERE id='p'");
  assert.equal((await f.ask('راجع نفس الصورة',()=>assert.fail(),{visionProposalId:'proposal'})).status,409);
 }finally{f.sqlite.close();}
});
test('photo metadata is isolated by session and withdrawn consent',async()=>{
 const f=fixture();try{
  assert.equal((await f.vision('',{...visionInput,consultationId:'foreign'},manager,()=>assert.fail())).status,404);
  assert.equal((await f.vision('',{...visionInput,consultationId:'own'})).status,201);
  assert.equal((await f.vision('/proposal?consultationId=other-session')).status,404);
  assert.equal((await f.ask('صورته قبل',()=>assert.fail(),{consultationId:'other-session',visionProposalId:'proposal'})).status,404);
  f.sqlite.exec("UPDATE customers SET cloud_ai_consent=0 WHERE id='customer'");
  assert.equal((await f.vision('/proposal?consultationId=own')).status,403);
  assert.equal((await f.ask('راجع الصورة',()=>assert.fail(),{visionProposalId:'proposal'})).status,403);
 }finally{f.sqlite.close();}
});
test('a prior-photo reference without a scope-bound identity asks locally rather than reusing a product guess',async()=>{
 const f=fixture();try{
  let paid=0;const r=await f.ask('أيش يناسبني من المنتج اللي صورته قبل؟',async()=>{paid++;return response(speech);});
  assert.equal(r.status,200);const body=await r.json();assert.equal(body.kind,'clarification');assert.deepEqual(body.productIds,[]);assert.equal(paid,0);
 }finally{f.sqlite.close();}
});
test('scientific sufficiency tool checks comparable reviewed evidence and does not promote label text to efficacy',async()=>{
 const f=fixture();try{
  let stage=0;
  const r=await f.ask('أشتي مقارنة الفعالية، هل الدليل يكفي؟',async(_,o)=>{
   if(++stage===1){assert.ok(JSON.parse(o.body).tools.some(t=>t.function.name==='assess_selected_evidence'));return tools(call('sufficiency','assess_selected_evidence',{productIds:['p','q']}));}
   const tool=JSON.parse(JSON.parse(o.body).messages.at(-1).content);
   assert.equal(tool.status,'insufficient_comparable_evidence');assert.deepEqual(tool.products.map(p=>p.evidenceCount),[1,0]);assert.equal(tool.winner,null);
   return response(speech);
  },{productIds:['p','q']});
  assert.equal(r.status,200);assert.equal(stage,2);
 }finally{f.sqlite.close();}
});

test('an asset first attached to one session cannot be reused in another or downgraded to unbound vision',async()=>{
 const f=fixture();try{
  assert.equal((await f.vision('',{...visionInput,consultationId:'own'})).status,201);
  const blocked=()=>assert.fail('must reject before provider dispatch');
  assert.equal((await f.vision('',{...visionInput,requestId:'second',consultationId:'other-session'},manager,blocked)).status,409);
  assert.equal((await f.vision('',{...visionInput,requestId:'unbound'},manager,blocked)).status,409);
 }finally{f.sqlite.close();}
});
test('skin, hair and scalp specialists can request separate factual gap assessments without claiming diagnoses',async()=>{
 const f=fixture();try{
  f.sqlite.exec(`UPDATE customers SET cosmetic_profile_json='{"skin_type":"جافة","goals":"ترطيب","reported_sensitivities":"غير مذكورة","current_products":"لا يوجد","hair_type":"مجعد"}' WHERE id='customer'`);
  let phase=0;
  const result=await f.ask('أشتي أراجع البشرة والشعر وفروة الرأس',async(_,o)=>{
   const body=JSON.parse(o.body);
   if(++phase===1){
    assert.ok(body.tools.some(t=>t.function.name==='assess_cosmetic_context'));
    return tools(...['skin','hair','scalp'].map(domain=>call('domain-'+domain,'assess_cosmetic_context',{domain})));
   }
   const replies=Object.fromEntries(body.messages.filter(m=>m.role==='tool').map(m=>{const v=JSON.parse(m.content);return [v.domain,v];}));
   assert.equal(replies.skin.facts.skin_type.reported,'جافة');
   assert.equal(replies.hair.facts.hair_type.reported,'مجعد');
   assert.ok(replies.scalp.missing.includes('scalp_characteristics'));
   assert.equal(replies.scalp.clinicalConclusion,null);
   return response(speech);
  });
  assert.equal(result.status,200);assert.equal(phase,2);
 }finally{f.sqlite.close();}
});
test('a selected-product claim via demonstrative and paraphrased guarantees is withheld, general education stays dynamic',async()=>{
 const f=fixture();try{
  const result=await f.ask('أشتي أعرف عن الدليل لهذا',async()=>response({...speech,answer:'هذا يضمن النتيجة وهو أفضل من غيره.'}));
  assert.equal(result.status,200);const body=await result.json();
  assert.ok(!body.answer.includes('يضمن النتيجة'));
  const neutral=await f.ask('أيش يعني عدم كفاية الأدلة؟',async()=>response({...speech,answer:'نتائج الدراسات لا تنطبق على جميع الأشخاص بالطريقة نفسها.'}));
  assert.equal((await neutral.json()).answer,'نتائج الدراسات لا تنطبق على جميع الأشخاص بالطريقة نفسها.');
 }finally{f.sqlite.close();}
});

test('revoking an attached image during generation cannot return or persist stale identity',async()=>{
 const f=fixture();try{
  assert.equal((await f.vision('',{...visionInput,consultationId:'own'})).status,201);
  assert.equal((await f.vision('/proposal/confirm?consultationId=own',confirmation)).status,200);
  f.sqlite.exec("UPDATE products SET review_status='verified' WHERE id='p'");
  const r=await f.ask('راجع اللي صورته قبل',async()=>{
   f.sqlite.exec("UPDATE product_images SET deletion_pending=1 WHERE id='i'");
   return response(speech);
  },{visionProposalId:'proposal'});
  assert.equal(r.status,409);
  assert.equal((await r.json()).answer,undefined);
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM messages').get().n,0);
  assert.equal(f.sqlite.prepare("SELECT actual_micro FROM ai_requests ORDER BY rowid DESC LIMIT 1").get().actual_micro,15);
 }finally{f.sqlite.close();}
});
test('in mixed intent output, the precise unsupported sentence is removed without throwing out general guidance',async()=>{
 const f=fixture();try{
  const r=await f.ask('أشتي أعرف عن المقارنة وطريقة قراءة الأدلة',async()=>response({...speech,answer:'اقرأ حجم عينة الدراسة قبل تعميم نتائجها. هذا يضمن النتيجة.'}));
  assert.equal((await r.json()).answer,'اقرأ حجم عينة الدراسة قبل تعميم نتائجها.');
  const negated=await f.ask('هل هذا مضمون؟',async()=>response({...speech,answer:'هذا لا يضمن النتيجة.'}));
  assert.equal((await negated.json()).answer,'هذا لا يضمن النتيجة.');
 }finally{f.sqlite.close();}
});
