import test from 'node:test';
import assert from 'node:assert/strict';
import {sqliteFixture} from '../test-support/sqlite.mjs';
import {getSelectedKnowledgeGraph,knowledgeGraphResultSafe} from '../src/knowledge-graph.mjs';
function fixture(){
 const {sqlite,DB}=sqliteFixture();sqlite.exec(`INSERT INTO staff VALUES('m','manager',1);
 INSERT INTO products(id,name,review_status,ingredients_json) VALUES('p','Product','verified','["Glycerin","Niacinamide","Unknown INCI"]'),('q','Other','verified','["Glycerin"]'),('draft','Unreviewed','draft','[]');
 INSERT INTO ingredient_knowledge(id,inci_name,normalized_name,source_url,facts_json,review_status) VALUES('g','Glycerin','glycerin','https://pubchem.ncbi.nlm.nih.gov/compound/753','{}','verified'),('n','Niacinamide','niacinamide','https://pubchem.ncbi.nlm.nih.gov/compound/936','{}','verified');
 INSERT INTO ingredient_interactions(id,ingredient_a,ingredient_b,precaution,source_url,review_status) VALUES('interaction','g','n','Recorded context-dependent precaution; not a universal incompatibility','https://example.org/review/12345678','verified');
 INSERT INTO product_evidence(id,product_id,product_revision,source_url,claim,evidence_type,review_status) VALUES('label','p',1,'https://example.org/label/12345678','Label lists cosmetic use.','label','verified'),('manufacturer','p',1,'https://example.org/manufacturer','Manufacturer claim only.','manufacturer','verified'),('foreign','q',1,'https://example.org/other','Other product claim.','label','verified');`);
 const scope={products:[{id:'p',revision:1}],evidenceIds:['label','manufacturer']};return {sqlite,DB,scope};
}
test('graph executes relational joins with exact identities, authorized evidence scopes and reviewed precautions',async()=>{
 const {sqlite,DB,scope}=fixture();const graph=await getSelectedKnowledgeGraph(DB,scope,['p']);assert.ok(knowledgeGraphResultSafe(graph));assert.ok(graph.edges.some(e=>e.from==='p:p'&&e.to==='i:g'&&e.relation==='contains'));assert.ok(graph.edges.some(e=>e.from==='p:p'&&e.to==='e:label'&&e.relation==='supported_by'));assert.ok(graph.edges.some(e=>e.relation==='recorded_precaution'&&e.source==='https://example.org/review/12345678'));assert.equal(graph.nodes.find(n=>n.id==='e:label').scope,'label_information_not_efficacy');assert.equal(graph.nodes.find(n=>n.id==='e:manufacturer').scope,'manufacturer_claim_not_independent');assert.equal(graph.coverage.unresolvedIngredients,1);assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM audit_events').get().n,0);
});
test('scope cannot add unselected products, foreign evidence or stale/draft products',async()=>{
 const {DB,scope}=fixture();await assert.rejects(getSelectedKnowledgeGraph(DB,scope,['q']),/not selected/);await assert.rejects(getSelectedKnowledgeGraph(DB,{...scope,evidenceIds:['foreign']},['p']),/evidence context changed/);await assert.rejects(getSelectedKnowledgeGraph(DB,{products:[{id:'p',revision:2}],evidenceIds:[]},['p']),/context changed/);await assert.rejects(getSelectedKnowledgeGraph(DB,{products:[{id:'draft',revision:1}],evidenceIds:[]},['draft']),/context changed/);
});
test('subset graph never leaks another selected product evidence or unrelated customer data',async()=>{
 const {sqlite,DB,scope}=fixture();sqlite.exec("INSERT INTO customers(id,name,phone,cosmetic_profile_json) VALUES('secret','Private customer','777123456','{\"goals\":\"private\"}')");const graph=await getSelectedKnowledgeGraph(DB,{products:[...scope.products,{id:'q',revision:1}],evidenceIds:[...scope.evidenceIds,'foreign']},['p']);assert.ok(!JSON.stringify(graph).includes('Other product claim'));assert.ok(!JSON.stringify(graph).includes('Private customer'));assert.ok(!graph.nodes.some(n=>n.id==='p:q'||n.id==='e:foreign'));
});
test('unreviewed ingredients and incomplete INCI remain explicit gaps without invented identity or safety',async()=>{
 const {sqlite,DB,scope}=fixture();sqlite.exec("UPDATE ingredient_knowledge SET review_status='draft' WHERE id='n';UPDATE products SET ingredients_json=NULL WHERE id='p'");const graph=await getSelectedKnowledgeGraph(DB,scope,['p']);assert.equal(graph.coverage.incompleteLists,1);assert.equal(graph.coverage.ingredientsMatched,0);assert.ok(!graph.nodes.some(n=>n.kind==='ingredient'));assert.ok(graph.limitation.includes('do not establish'));assert.ok(!graph.edges.some(e=>e.relation==='recorded_precaution'));
});
test('retracted evidence and unverified sources cannot remain authorized graph support',async()=>{
 const {sqlite,DB,scope}=fixture();sqlite.exec("UPDATE product_evidence SET review_status='retracted' WHERE id='label'");await assert.rejects(getSelectedKnowledgeGraph(DB,scope,['p']),/evidence context changed/);
 const next=fixture();next.sqlite.exec("UPDATE product_evidence SET source_url='http://insecure.test' WHERE id='label'");await assert.rejects(getSelectedKnowledgeGraph(next.DB,next.scope,['p']),/evidence context changed/);
});
test('mutation of evidence or ingredient source during retrieval rejects graph instead of returning stale relationships',async()=>{
 for(const target of ['evidence','ingredient']){const f=fixture();let changed=false;const wrapped={...f.DB,prepare(sql){const statement=f.DB.prepare(sql);return {...statement,bind(...args){const bound=statement.bind(...args);if(sql.includes('FROM ingredient_interactions')&&!changed){const all=bound.all;return {...bound,all:async()=>{const result=await all();changed=true;f.sqlite.exec(target==='evidence'?"UPDATE product_evidence SET claim='Changed source claim' WHERE id='label'":"UPDATE ingredient_knowledge SET source_url='https://changed.example/ingredient' WHERE id='g'");return result;}};}return bound;}};}};await assert.rejects(getSelectedKnowledgeGraph(wrapped,f.scope,['p']),/context changed/);assert.equal(changed,true);}
});
test('large graph is bounded with explicit omission counts and no dangling edges or clipped claims',async()=>{
 const f=fixture(),names=[];for(let i=0;i<50;i++){const name='Ingredient '+i;names.push(name);f.sqlite.prepare("INSERT INTO ingredient_knowledge(id,inci_name,normalized_name,source_url,facts_json,review_status) VALUES(?,?,?,?,?,'verified')").run('i'+i,name,name.toLowerCase(),'https://example.org/ingredient/'+i,'{}');}f.sqlite.prepare("UPDATE products SET ingredients_json=? WHERE id='p'").run(JSON.stringify(names));const graph=await getSelectedKnowledgeGraph(f.DB,f.scope,['p']);assert.ok(JSON.stringify(graph).length<=3500);assert.ok(graph.truncated.nodes>0);assert.ok(graph.truncated.edges>0);assert.ok(graph.nodes.length<=60&&graph.edges.length<=100);assert.ok(knowledgeGraphResultSafe(graph));for(const edge of graph.edges)assert.ok(graph.nodes.some(n=>n.id===edge.from)&&graph.nodes.some(n=>n.id===edge.to));
});
test('graph result validator permits scientific URL identifiers but rejects extra fields, dangling edges and injected contact prose',async()=>{
 const f=fixture(),graph=await getSelectedKnowledgeGraph(f.DB,f.scope,['p']);assert.ok(knowledgeGraphResultSafe(graph));assert.equal(knowledgeGraphResultSafe({...graph,secret:'unknown field'}),false);assert.equal(knowledgeGraphResultSafe({...graph,edges:[...graph.edges,{from:'p:p',relation:'contains',to:'i:missing'}]}),false);assert.equal(knowledgeGraphResultSafe({...graph,nodes:graph.nodes.map(n=>n.kind==='product'?{...n,name:'Private 777123456'}:n)}),false);
});
test('five-product graph with fifty ingredient lookups uses bounded bulk reads',async()=>{const f=fixture(),names=['Glycerin'];for(let i=0;i<49;i++){const name='Ingredient '+i;names.push(name);f.sqlite.prepare("INSERT INTO ingredient_knowledge(id,inci_name,normalized_name,source_url,facts_json,review_status) VALUES(?,?,?,?,?,'verified')").run('bulk'+i,name,name.toLowerCase(),'https://example.org/ingredient/'+i,'{}');}f.sqlite.prepare("UPDATE products SET ingredients_json=? WHERE id='p'").run(JSON.stringify(names));for(const id of ['x','y','z'])f.sqlite.prepare("INSERT INTO products(id,name,review_status,ingredients_json) VALUES(?,?,'verified','[\"Glycerin\"]')").run(id,'Product '+id);let reads=0,ingredientReads=0;const wrapped={...f.DB,prepare(sql){reads++;if(sql.includes('FROM ingredient_knowledge'))ingredientReads++;return f.DB.prepare(sql);}};const products=['p','q','x','y','z'].map(id=>({id,revision:1}));const graph=await getSelectedKnowledgeGraph(wrapped,{products,evidenceIds:f.scope.evidenceIds},products.map(p=>p.id));assert.equal(graph.coverage.ingredientsLookedUp,50);assert.equal(ingredientReads,2);assert.ok(reads<=16);assert.ok(knowledgeGraphResultSafe(graph));});

test('graph capability is dynamically exposed only for a selected product scope',async()=>{const {availableSemanticTools,executeSemanticTool}=await import('../src/semantic-tools.mjs');const f=fixture();assert.equal(availableSemanticTools({}).some(t=>t.function.name==='get_selected_knowledge_graph'),false);assert.equal(availableSemanticTools({},f.scope).some(t=>t.function.name==='get_selected_knowledge_graph'),true);await assert.rejects(executeSemanticTool(f.DB,{function:{name:'get_selected_knowledge_graph',arguments:JSON.stringify({productIds:['q']})}},f.scope),/not selected/);});
test('central native tool loop actually retrieves graph relationships and preserves scientific source identifiers',async()=>{const {runAgentLoop}=await import('../src/agent-loop.mjs');const f=fixture();let calls=0,authorizations=0;const result=await runAgentLoop({DB:f.DB,OPENROUTER_API_KEY:'synthetic',OPENROUTER_MODEL:'synthetic'},{instructions:'Scientific graph test',input:'review selected relationships',maxOutputTokens:100},{scope:f.scope,capMicro:100,perCallReserveMicro:50,authorize:async()=>{authorizations++;return true;},fetcher:async(url,options)=>{calls++;const body=JSON.parse(options.body);if(calls===1)return Response.json({choices:[{finish_reason:'tool_calls',message:{tool_calls:[{id:'graph1',type:'function',function:{name:'get_selected_knowledge_graph',arguments:JSON.stringify({productIds:['p']})}}]}}],usage:{cost:0.000001}});const reply=body.messages.find(m=>m.role==='tool');assert.ok(reply);const graph=JSON.parse(reply.content);assert.ok(knowledgeGraphResultSafe(graph));assert.ok(graph.edges.some(e=>e.relation==='contains'));assert.ok(reply.content.includes('https://example.org/label/12345678'));return Response.json({choices:[{finish_reason:'stop',message:{content:'Scientific result requiring review'}}],usage:{cost:0.000001}});}});assert.equal(calls,2);assert.equal(result.actualMicro,2);assert.ok(authorizations>=3);});

test('optional graph relationships cannot displace a recorded precaution under the graph limit',async()=>{
 const f=fixture(),names=[];
 try{
 for(let i=0;i<40;i++){
  const name=('Ingredient '+i+' '+('long scientific name '.repeat(4))).trim();
  names.push(name);
  f.sqlite.prepare("INSERT INTO ingredient_knowledge(id,inci_name,normalized_name,source_url,facts_json,review_status) VALUES(?,?,?,?,?,'verified')").run('priority'+i,name,name.toLowerCase(),'https://example.org/ingredient/'+i,'{}');
 }
 names.push('Glycerin','Niacinamide');
 f.sqlite.prepare("UPDATE products SET ingredients_json=? WHERE id='p'").run(JSON.stringify(names));
 const graph=await getSelectedKnowledgeGraph(f.DB,f.scope,['p']);
 assert.ok(knowledgeGraphResultSafe(graph));
 assert.ok(graph.truncated.edges>0);
 assert.ok(graph.edges.some(edge=>edge.relation==='recorded_precaution'&&edge.from==='i:g'&&edge.to==='i:n'));
 }finally{f.sqlite.close();}
});
