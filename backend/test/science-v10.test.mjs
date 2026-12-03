import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {sqliteFixture} from '../test-support/sqlite.mjs';
import {stageKnowledgePack} from '../src/knowledge-pack.mjs';
import {availableSemanticTools,executeSemanticTool} from '../src/semantic-tools.mjs';
import {handleIngredientAdmin} from '../src/ingredient-admin.mjs';
import {handleAdvisor} from '../src/advisor.mjs';
const pack=()=>JSON.parse(readFileSync(new URL('../../docs/evidence/V10_COSMETIC_KNOWLEDGE_PACK.json',import.meta.url),'utf8'));
const call=(name,args,id='fixture')=>({id,type:'function',function:{name,arguments:JSON.stringify(args)}});
const ingredient=(db,name)=>executeSemanticTool(db,call('inspect_ingredient_knowledge',{name}));
const manager={id:'m',role:'manager'};
const options={productId:'p',goal:'skin_hydration',population:'healthy_adult_skin',allowResearch:false};
const review=(db,scope,args=options)=>executeSemanticTool(db,call('review_cosmetic_options',args),scope);
function fixture(){
 const x=sqliteFixture();
 x.sqlite.exec("INSERT INTO staff VALUES('m','manager',1); INSERT INTO products(id,name,ingredients_json,review_status) VALUES('p','مرطب تجريبي','[\"جلسرين\",\"Unknown\"]','verified'),('q','منتج مجاور','[\"Glycerin\"]','verified')");
 return {...x,scope:{products:[{id:'p',revision:1}],evidenceIds:[]}};
}
const statusPatch=(DB,id,actor=manager)=>handleIngredientAdmin(new Request('https://test/v1/ingredients/'+id,{method:'PATCH',body:'{"status":"verified"}'}),{DB},actor,new URL('https://test/v1/ingredients/'+id));
test('real source records stage as drafts; exact bilingual lookup and study limits only after authorized review',async()=>{
 const f=fixture();try{
  const first=await stageKnowledgePack(f.DB,pack());
  assert.ok(first.staged.length>=6);
  assert.equal((await ingredient(f.DB,'جلسرين')).status,'not_found');
  const id=first.staged.find(x=>x.name==='Glycerin').id;
  assert.equal((await statusPatch(f.DB,id,{id:'e',role:'employee'})).status,403);
  assert.equal((await statusPatch(f.DB,id)).status,200);
  const out=await ingredient(f.DB,'جلسرين');
  assert.equal(out.identity.inci,'Glycerin');
  assert.equal((await ingredient(f.DB,'Glycerol')).identity.id,out.identity.id);
  assert.equal(out.functions[0],'humectant');
  assert.equal(out.findings[0].scope,'formulation_study');
  assert.equal(out.provenance.functionSources[0].sourceUrl,'https://pubmed.ncbi.nlm.nih.gov/18498456/');
  assert.equal(out.productConcentration,null);
  assert.equal((await ingredient(f.DB,'Allantoin Panthenol')).status,'not_found');
  const again=await stageKnowledgePack(f.DB,pack());
  assert.equal(again.staged.length,0);
  assert.equal(again.unchanged.length,first.staged.length);
  assert.equal(f.sqlite.prepare('SELECT review_status FROM ingredient_knowledge WHERE id=?').get(id).review_status,'verified');
 }finally{f.sqlite.close();}
});
test('pack rejects duplicate conceptual names, unsupported source types and invalid version without partial staging',async()=>{
 const f=fixture();try{
  for(const mutate of [
   p=>p.ingredients.push({...p.ingredients[0],name:'  GLYCERIN '}),
   p=>p.ingredients.at(-1).identitySource.url='https://example.test/not-a-curated-source',
   p=>p.version='current',
  ]){
   const p=pack();mutate(p);await assert.rejects(stageKnowledgePack(f.DB,p));
   assert.equal(f.sqlite.prepare('SELECT count(*) AS n FROM ingredient_knowledge').get().n,0);
  }
  const p=pack();await stageKnowledgePack(f.DB,p);
  const newer=pack();newer.version='1.1.0';newer.ingredients[0].arabicLabels=['غليسرين'];
  const update=await stageKnowledgePack(f.DB,newer);
  assert.equal(update.staged.length,0);
  assert.ok(update.needsManualComparison.some(i=>i.name==='Glycerin'));
 }finally{f.sqlite.close();}
});
const methodology=JSON.stringify({findings:Object.fromEntries(['bias','sample_size','directness','precision','consistency'].map(k=>[k,{status:'low_concern',rationale:'Independently reviewed fixture context'}]))});
function putEvidence(f,id,{type='peer_reviewed',population='healthy adult skin',outcome='skin hydration',direction='supports',source='https://example.test/trial/'+id,product='p',revision=1}={}){
 f.sqlite.prepare('INSERT INTO product_evidence(id,product_id,product_revision,source_url,claim,evidence_type,review_status,methodology_json,comparison_json) VALUES(?,?,?,?,?,?,?, ?,?)')
 .run(id,product,revision,source,'نتيجة تجريبية محددة '+id,type,'verified',methodology,JSON.stringify({claimKey:'skin hydration',population,outcome,concentration:'as tested',duration:'10 days',direction}));
 f.scope.evidenceIds.push(id);
}
async function seeded(f){
 const r=await stageKnowledgePack(f.DB,pack());
 const g=r.staged.find(x=>x.name==='Glycerin');
 assert.equal((await statusPatch(f.DB,g.id)).status,200);
 return g;
}
test('structured plan joins formulation, appropriate criteria and directly scoped evidence without external research',async()=>{
 const f=fixture();try{
  await seeded(f);
  putEvidence(f,'direct');
  putEvidence(f,'same',{source:'https://example.test/trial/direct#reference'});
  putEvidence(f,'different',{population:'eczema'});
  putEvidence(f,'wrong_end',{outcome:'transepidermal water loss'});
  putEvidence(f,'label',{type:'label'});
  putEvidence(f,'old',{revision:2});
  putEvidence(f,'other',{product:'q'});
  const out=await review(f.DB,{...f.scope,researchEnabled:true,fetcher:()=>assert.fail('Research not needed')},{...options,allowResearch:true});
  assert.deepEqual(out.selectionCriteria.matchedFunctions,['humectant']);
  assert.equal(out.formulation.coverage.resolved,1);
  assert.equal(out.evidence.status,'direct_context_available');
  assert.deepEqual(out.evidence.direct.map(x=>x.id),['direct']);
  assert.ok(out.evidence.gaps.includes('population_mismatch'));
  assert.ok(out.evidence.gaps.includes('outcome_mismatch'));
  assert.equal(out.research.status,'not_needed');
  assert.equal(out.individualSuitability,'not_established');
  assert.equal(out.recommendation,null);
 }finally{f.sqlite.close();}
});
test('conditional research never uses sensitive inputs, never settles conflict with metadata, and honors scope',async()=>{
 const f=fixture();try{
  await seeded(f);
  putEvidence(f,'direct');
  putEvidence(f,'opposes',{direction:'opposes'});
  const requests=[];
  const scope={...f.scope,researchEnabled:true,cosmeticResearchCache:new Map(),fetcher:async url=>{
   requests.push(new URL(url));
   return Response.json({resultList:{result:[{id:'18498456',source:'MED',pmid:'18498456',title:'A title',pmcid:'PMC123',isOpenAccess:'Y',inPMC:'Y'}]}});
  }};
  const input={...options,allowResearch:true};
  const a=await review(f.DB,scope,input);
  const b=await review(f.DB,scope,input);
  assert.deepEqual(a,b);
  assert.equal(a.evidence.status,'conflicting');
  assert.equal(a.evidence.direct.length,0);
  assert.equal(a.research.status,'unreviewed_candidates');
  assert.equal(a.research.records[0].articleAccess,'open_access_reported');
  assert.equal(requests.length,1);
  assert.match(requests[0].searchParams.get('query'),/^"Glycerin" AND "skin hydration"$/);
  assert.doesNotMatch(requests[0].href,/healthy|customer|skin_hydration/);
  await assert.rejects(review(f.DB,scope,{...input,productId:'q'}),/not selected/);
  assert.equal(requests.length,1);
  assert.equal((await review(f.DB,{...scope,researchEnabled:false},input)).research.status,'disabled');
 }finally{f.sqlite.close();}
});
test('advisor tool call reaches real staged/reviewed knowledge and returns useful grounded answer in two model contract stages',async()=>{
 const f=fixture();try{
  await seeded(f);putEvidence(f,'direct');
  f.sqlite.prepare('INSERT INTO ai_budget(month,limit_micro) VALUES(?,100000)').run(new Date().toISOString().slice(0,7));
  const env={DB:f.DB,AI_ENABLED:'true',AI_PROVIDER:'openrouter',OPENROUTER_API_KEY:'fixture',OPENROUTER_MODEL:'fixture',AI_REQUEST_RESERVE_MICRO:'1000',AI_AGENT_TOOLS_ENABLED:'true'};
  let stages=0;
  const response=await handleAdvisor(new Request('https://test/v1/advisor',{method:'POST',body:JSON.stringify({question:'ذلحين أيش يفيد هذا المرطب للجفاف؟ وأشتي الدليل مش كلام إعلان.',productIds:['p']})}),env,manager,async (_,init)=>{
   const json=JSON.parse(init.body);
   if(++stages===1){
    assert.ok(json.tools.some(t=>t.function.name==='review_cosmetic_options'));
    return Response.json({usage:{cost:0.00001},choices:[{finish_reason:'tool_calls',message:{tool_calls:[call('review_cosmetic_options',options)]}}]});
   }
   const out=JSON.parse(json.messages.find(m=>m.role==='tool').content);
   assert.deepEqual(out.selectionCriteria.matchedFunctions,['humectant']);
   assert.equal(out.evidence.direct[0].id,'direct');
   return Response.json({usage:{cost:0.00001},choices:[{finish_reason:'stop',message:{content:JSON.stringify({kind:'advice',answer:'عندنا نتيجة مراجعة في سياق محدد؛ ما نقدر نعممها على كل الحالات.',claims:[{productId:'p',text:'نتيجة تجريبية محددة direct',evidenceIds:['direct']}],limitations:[]})}}]});
  });
  assert.equal(response.status,200);assert.equal(stages,2);
  assert.equal((await response.json()).claims?.[0]?.evidenceIds[0],'direct');
  assert.ok(!availableSemanticTools(env,{}).some(t=>t.function.name==='review_cosmetic_options'));
 }finally{f.sqlite.close();}
});

test('historical recall retains an explicit linked correction with no query word and does not cross topic reset',async()=>{
 const {recallRelevantTurns}=await import('../src/conversation-recall.mjs');
 const {hybridRecall}=await import('../src/hybrid-recall.mjs');
 const u=body=>({role:'user',body});
 const raw=[u('خصائص بشرتي دهنية'),{role:'assistant',body:'كل الوجه؟'},u('لا، قصدي الجبهة بس والخدود ناشفة'),
  u('أحب القوام الخفيف'),{role:'assistant',body:'تمام'},u('آخر كلام عن القوام')];
 const expected=u('لا، قصدي الجبهة بس والخدود ناشفة');
 for(const recall of [recallRelevantTurns,hybridRecall]){
  assert.ok((await recall('أيش يناسب بشرتي؟',raw,{recentCount:1,maxRecall:2})).some(x=>x.body===expected.body));
  assert.deepEqual(await recall('أيش يناسب بشرتي؟',[...raw,u('موضوع جديد'),u('نتكلم عن حاجة ثانية')],{recentCount:1,maxRecall:2}),[]);
 }
 const out=await hybridRecall('أيش يناسب بشرتي؟',raw,{recentCount:1,maxRecall:1,embed:async input=>({model:'fixture',vectors:input.map((_,i)=>i<=1?[1,0]:[0,1])})});
 assert.deepEqual(out,[expected]);
});

test('selected product comparison resolves reviewed aliases without equating unknown ingredients or inventory',async()=>{
 const f=fixture();try{
  const g=await seeded(f);
  const products=f.sqlite.prepare("SELECT id,name,brand,variant,ingredients_json,revision FROM products ORDER BY id").all();
  const out=await executeSemanticTool(f.DB,call('compare_selected_products',{productIds:['p','q']}),{products,evidenceIds:[],ingredientDossiers:new Map()});
  assert.deepEqual(out.commonRecordedIngredients,[]);
  assert.deepEqual(out.reviewedIdentityOverlap.common,[{id:g.id,inci:'Glycerin'}]);
  assert.equal(out.reviewedIdentityOverlap.status,'partial');
  assert.equal(out.efficacyStatus,'no_comparative_conclusion');
  assert.equal(Object.hasOwn(out,'availability'),false);
 }finally{f.sqlite.close();}
});

test('central final review removes incompatible directions from duplicate source records but keeps unrelated supported facts',async()=>{
 const f=fixture();try{
  await seeded(f);
  putEvidence(f,'a',{source:'https://example.test/study'});
  putEvidence(f,'b',{source:'https://example.test/study#other',direction:'opposes'});
  const b=f.sqlite.prepare("SELECT comparison_json FROM product_evidence WHERE id='b'").get();
  f.sqlite.prepare("UPDATE product_evidence SET comparison_json=? WHERE id='b'").run(JSON.stringify({...JSON.parse(b.comparison_json),duration:'different window'}));
  putEvidence(f,'label',{type:'label'});
  f.sqlite.prepare('INSERT INTO ai_budget(month,limit_micro) VALUES(?,100000)').run(new Date().toISOString().slice(0,7));
  const env={DB:f.DB,AI_ENABLED:'true',AI_PROVIDER:'openrouter',OPENROUTER_API_KEY:'fixture',OPENROUTER_MODEL:'fixture',AI_REQUEST_RESERVE_MICRO:'1000',AI_AGENT_TOOLS_ENABLED:'true'};
  let stage=0;
  const result=await handleAdvisor(new Request('https://test/v1/advisor',{method:'POST',body:JSON.stringify({question:'أشتي دليل الترطيب وقل لي أيش مكتوب بالملصق',productIds:['p']})}),env,manager,async (_,init)=>{
   if(++stage===1)return Response.json({usage:{cost:0.00001},choices:[{finish_reason:'tool_calls',message:{tool_calls:[call('review_cosmetic_options',options)]}}]});
   assert.deepEqual(JSON.parse(JSON.parse(init.body).messages.find(m=>m.role==='tool').content).evidence.conflictingIds,['a','b']);
   return Response.json({usage:{cost:0.00001},choices:[{finish_reason:'stop',message:{content:JSON.stringify({kind:'advice',answer:'المعلومة المتاحة من الملصق منفصلة عن دليل الترطيب.',claims:['a','label'].map(id=>({productId:'p',text:'نتيجة تجريبية محددة '+id,evidenceIds:[id]})),limitations:[]})}}]});
  });
  assert.equal(result.status,200);
  const body=await result.json();
  assert.deepEqual(body.claims.map(c=>c.evidenceIds[0]),['label']);
  assert.ok(body.limitations.some(x=>x.includes('متعارضة')));
 }finally{f.sqlite.close();}
});
