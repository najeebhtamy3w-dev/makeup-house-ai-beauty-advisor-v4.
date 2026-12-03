import test from 'node:test';
import assert from 'node:assert/strict';
import {sqliteFixture} from '../test-support/sqlite.mjs';
import {executeSemanticTool,availableSemanticTools} from '../src/semantic-tools.mjs';
import {handleAdvisor} from '../src/advisor.mjs';
import {runAgentLoop} from '../src/agent-loop.mjs';
const actor={id:'m',role:'manager'};
const tools=(...tool_calls)=>Response.json({usage:{cost:0.00001},choices:[{finish_reason:'tool_calls',message:{tool_calls}}]});
const answer=value=>Response.json({usage:{cost:0.00001},choices:[{finish_reason:'stop',message:{content:JSON.stringify(value)}}]});
const call=(id,name,args)=>({id,type:'function',function:{name,arguments:JSON.stringify(args)}});
const get=(name,args)=>call('fixture',name,args);
const official='https://example.test/reviewed';
function fixture(){
 const {DB,sqlite}=sqliteFixture();
 sqlite.exec(`INSERT INTO staff VALUES('m','manager',1);
 INSERT INTO products(id,name,ingredients_json,review_status) VALUES('p','مرطب تجريبي','["جلسرين","Niacinamide","Betaine","Unknown"]','verified'),('q','منظف تجريبي','["Glycerin"]','verified');
 INSERT INTO product_evidence(id,product_id,product_revision,source_url,claim,evidence_type,review_status) VALUES('e','p',1,'https://example.test/label','يذكر الملصق أن قائمة العبوة تشمل الجلسرين','label','verified');
 INSERT INTO ai_budget(month,limit_micro) VALUES('2026-12',100000);`);
 sqlite.prepare('INSERT OR IGNORE INTO ai_budget(month,limit_micro) VALUES(?,100000)').run(new Date().toISOString().slice(0,7));
 const put=(id,inci,facts,status='verified')=>sqlite.prepare('INSERT INTO ingredient_knowledge(id,inci_name,normalized_name,source_url,facts_json,review_status) VALUES(?,?,?,?,?,?)').run(id,inci,inci.toLowerCase(),official,JSON.stringify(facts),status);
 const glycerin={verifiedAliases:[{name:'جلسرين',normalized:'جلسرين',sourceUrl:official},{name:'Glycerol',normalized:'glycerol',sourceUrl:official}],
  cosmeticFunctions:['humectant'],mechanisms:[{text:'وصف آلية في مرجع افتراضي للاختبار',sourceUrl:official}],
  reviewedFindings:[{statement:'أثر محدد ضمن عينة اختبار افتراضية',scope:'ingredient_study',sourceUrl:official,concentrationPercent:5},
   {statement:'ملف مجهول لا يجوز إرساله',scope:'ingredient_study',sourceUrl:'http://example.test/insecure',concentrationPercent:9}],
  precautions:[{text:'احتياط تجريبي موثق في البيانات الاصطناعية',sourceUrl:official}]};
 put('g','Glycerin',glycerin);
 put('n','Niacinamide',{cosmeticFunctions:['skin_conditioning']});
 put('b','Betaine',{cosmeticFunctions:['humectant']});
 sqlite.exec("INSERT INTO ingredient_interactions(id,ingredient_a,ingredient_b,precaution,source_url,review_status) VALUES('first','b','g','مراجعة تركيبة تجريبية','https://example.test/rule','verified'),('second','g','n','احتياط تجريبي ثان','https://example.test/rule2','verified')");
 const products=[{id:'p',revision:1},{id:'q',revision:1}];
 const env={DB,AI_ENABLED:'true',AI_PROVIDER:'openrouter',OPENROUTER_API_KEY:'fixture',OPENROUTER_MODEL:'fixture',AI_REQUEST_RESERVE_MICRO:'1000',AI_AGENT_TOOLS_ENABLED:'true'};
 const ask=(question,send,productIds=['p'])=>handleAdvisor(new Request('https://test/v1/advisor',{method:'POST',body:JSON.stringify({question,productIds})}),env,actor,send);
 return {DB,sqlite,scope:{products,evidenceIds:['e']},put,env,ask};
}
test('curated Arabic/English aliases resolve canonical identity and expose source-scoped facts only',async()=>{
 const f=fixture();try{
  const out=await executeSemanticTool(f.DB,get('inspect_ingredient_knowledge',{name:'  جلسرين '}));
  assert.equal(out.identity.id,'g');assert.equal(out.identity.inci,'Glycerin');assert.equal(out.identity.match,'verified_alias');
  assert.equal(out.identity.aliasSource,official);assert.equal(out.findings.length,1);assert.equal(out.findings[0].concentrationPercent,5);
  assert.equal(out.findings[0].scope,'ingredient_study');assert.equal(out.productConcentration,null);
  assert.ok(!JSON.stringify(out).includes('ملف مجهول'));
 }finally{f.sqlite.close();}
});
test('ambiguous verified alias abstains, draft aliases never resolve, and chemical names are not fuzzily merged',async()=>{
 const f=fixture();try{
  f.put('new','Sodium Lactate',{verifiedAliases:[{name:'جلسرين',normalized:'جلسرين',sourceUrl:official}]});
  f.put('draft','Other',{verifiedAliases:[{name:'اسم غير مراجع',normalized:'اسم غير مراجع',sourceUrl:official}]},'draft');
  const lookup=name=>executeSemanticTool(f.DB,get('inspect_ingredient_knowledge',{name}));
  assert.equal((await lookup('جلسرين')).status,'ambiguous_alias');
  assert.equal((await lookup('اسم غير مراجع')).status,'not_found');
  assert.equal((await lookup('Glycerin 2')).status,'not_found');
  assert.equal((await lookup('Glycerol')).identity.id,'g');
 }finally{f.sqlite.close();}
});
test('formulation analysis resolves groups and connected precautions without inferring concentration or pH',async()=>{
 const f=fixture();try{
  const out=await executeSemanticTool(f.DB,get('inspect_selected_formulation',{productId:'p'}),f.scope);
  assert.deepEqual(out.coverage,{listed:4,resolved:3,unresolved:['Unknown'],truncated:false});
  assert.equal(out.functionalGroups.find(group=>group.name==='humectant').ingredientIds.length,2);
  assert.ok(out.interactionGroups.some(group=>group.ingredientIds.length===3&&group.reviewedRuleCount===2));
  assert.equal(out.productConcentration,null);assert.equal(out.productPH,null);assert.equal(out.compatibility,'requires_review');
  await assert.rejects(executeSemanticTool(f.DB,get('inspect_selected_formulation',{productId:'x'}),f.scope),/not selected/);
 }finally{f.sqlite.close();}
});
const epmc=(flag=false)=>Response.json({resultList:{result:[{id:'1234',source:'MED',pmid:'1234',doi:'10.1234/One',pmcid:'PMC123',title:'Synthetic duplicate article',pubType:'Randomized Controlled Trial',...(flag?{commentCorrectionList:{commentCorrection:[{type:'Retraction in'}]}}:{})}]}});
const esearch=()=>Response.json({esearchresult:{idlist:['1234','5678']}});
const esummary=()=>Response.json({result:{uids:['1234','5678'],'1234':{uid:'1234',title:'Duplicate article',pubtype:['Randomized Controlled Trial'],articleids:[{idtype:'doi',value:'10.1234/one'},{idtype:'pmc',value:'PMC123'}]},
'5678':{uid:'5678',title:'Another review',pubtype:['Systematic Review'],articleids:[{idtype:'doi',value:'10.1234/other'}]}}});
test('research map sends bounded source-specific queries, merges DOI/PMID/PMCID and preserves quarantine',async()=>{
 const urls=[];
 const out=await executeSemanticTool(null,get('research_evidence_map',{ingredient:'glycerol',outcome:'skin hydration',design:'randomized_trial'}),{researchEnabled:true,pubmedEnabled:true,fetcher:async url=>{
  urls.push(new URL(url));return url.includes('europepmc')?epmc(true):url.includes('esearch')?esearch():esummary();
 }});
 assert.equal(urls.length,3);assert.match(urls.find(u=>u.pathname.endsWith('esearch.fcgi')).searchParams.get('term'),/Randomized Controlled Trial/);
 assert.deepEqual(out.sources.map(s=>s.status),['ok','ok']);
 assert.equal(out.records.length,2);
 const duplicate=out.records.find(p=>p.identifiers.pmid==='1234');
 assert.equal(duplicate.links.length,2);assert.equal(duplicate.status,'quarantined');
 assert.ok(!JSON.stringify(duplicate).includes('Synthetic duplicate article'));
 assert.equal(out.records.find(p=>p.identifiers.pmid==='5678').status,'unreviewed');
});
test('failed optional research source remains visible and does not nullify real discovery from the other source',async()=>{
 const out=await executeSemanticTool(null,get('research_evidence_map',{ingredient:'glycerol',outcome:'skin hydration',design:'any'}),{researchEnabled:true,pubmedEnabled:true,fetcher:async url=>url.includes('europepmc')?epmc():new Response('',{status:503})});
 assert.equal(out.sources[1].status,'unavailable');assert.equal(out.records.length,1);
 assert.equal(out.records[0].status,'unreviewed');
});
test('central route returns a useful exact supported label claim, with bounded context and no extra model round',async()=>{
 const f=fixture();try{
  let phase=0;
  const result=await f.ask('ذلحين أشتي أفهم الجلسرين في هذا المرطب، مش مقارنة سعر',async(_,o)=>{
   const b=JSON.parse(o.body);
   if(++phase===1){
    assert.ok(b.tools.some(t=>t.function.name==='read_reviewed_evidence_brief'));
    return tools(call('knowledge','inspect_ingredient_knowledge',{name:'جلسرين'}),call('proof','read_reviewed_evidence_brief',{productId:'p'}));
   }
   const toolOutputs=b.messages.filter(m=>m.role==='tool').map(m=>JSON.parse(m.content));
   assert.equal(toolOutputs[0].identity.inci,'Glycerin');
   assert.equal(toolOutputs[1].records[0].scope,'label_information_not_efficacy');
   return answer({kind:'advice',answer:'يمكننا التمييز بين معلومات الملصق ودليل الفعالية.',claims:[{productId:'p',text:'يذكر الملصق أن قائمة العبوة تشمل الجلسرين',evidenceIds:['e']}],limitations:[]});
  });
  assert.equal(result.status,200);const body=await result.json();
  assert.equal(body.kind,'advice');assert.equal(body.claims[0].evidenceIds[0],'e');assert.equal(phase,2);
 }finally{f.sqlite.close();}
});
test('compound formulation and dossier calls share the same canonical identity work inside the turn',async()=>{
 const f=fixture();try{
  let lookups=0,stage=0;
  const DB={...f.DB,prepare(sql){const stmt=f.DB.prepare(sql);return {...stmt,bind(...args){
   if(sql.includes('normalized_name=?')&&args[0]==='جلسرين')lookups++;
   return stmt.bind(...args);
  }};}};
  const result=await runAgentLoop({...f.env,DB},{instructions:'Fixture',input:'تركيبة ومكون الجلسرين',maxOutputTokens:100},
   {scope:f.scope,capMicro:100,authorize:async()=>true,fetcher:async()=>++stage===1?
    tools(call('knowledge','inspect_ingredient_knowledge',{name:'جلسرين'}),call('formula','inspect_selected_formulation',{productId:'p'})):
    answer({kind:'advice',answer:'تحقق مبدئي',claims:[],limitations:[]})});
  assert.equal(result.actualMicro,20);assert.equal(lookups,1);
 }finally{f.sqlite.close();}
});

test('PubChem in central tool scope discovers identity candidates, never reviewed aliases or evidence',async()=>{
 const out=await executeSemanticTool(null,get('find_ingredient_identity_candidates',{name:'Glycerol'}),{researchEnabled:true,fetcher:async url=>{
  const u=new URL(url);assert.equal(u.hostname,'pubchem.ncbi.nlm.nih.gov');
  assert.ok(u.pathname.includes('/compound/name/Glycerol/property/'));
  return Response.json({PropertyTable:{Properties:[{CID:753,MolecularFormula:'C3H8O3',IUPACName:'propane-1,2,3-triol'}]}});
 }});
 assert.equal(out.results[0].cid,753);assert.equal(out.results[0].reviewStatus,'unreviewed');
 assert.equal(out.results[0].scope,'chemical_identity_only');assert.equal(out.verifiedAlias,false);
});
