import {normalizeIngredient} from './ingredient-knowledge.mjs';
import {retrieveEvidence} from './knowledge.mjs';
import {checkCompatibility} from './ingredient-compatibility.mjs';
import {redactContact} from './privacy.mjs';
const ID=/^[A-Za-z0-9_-]{1,80}$/;
const LIMIT=3500;
const explanation='Recorded relationships only. Ingredient presence, missing interaction rules and evidence metadata do not establish formulation efficacy, compatibility or individual safety. Evidence scope remains binding.';
function ordered(value){if(Array.isArray(value))return value.map(ordered);if(value&&typeof value==='object')return Object.fromEntries(Object.keys(value).sort().map(key=>[key,ordered(value[key])]));return value;}
const serialized=value=>JSON.stringify(ordered(value));
const clean=value=>redactContact(value);
function safeSource(value){try{const url=new URL(value);return url.protocol==='https:'&&!url.username&&!url.password&&url.href.length<=2048?url.href:null;}catch{return null;}}
function validate(scope,requested){
 if(!scope||!Array.isArray(scope.products)||scope.products.length<1||scope.products.length>5||scope.products.some(p=>!p||!ID.test(p.id??'')||!Number.isSafeInteger(p.revision)||p.revision<1)||new Set(scope.products.map(p=>p.id)).size!==scope.products.length)throw Error('Invalid graph product scope');
 if(!Array.isArray(scope.evidenceIds)||scope.evidenceIds.length>40||scope.evidenceIds.some(id=>typeof id!=='string'||!ID.test(id))||new Set(scope.evidenceIds).size!==scope.evidenceIds.length)throw Error('Invalid graph evidence scope');
 if(!Array.isArray(requested)||requested.length<1||requested.length>5||requested.some(id=>typeof id!=='string'||!scope.products.some(p=>p.id===id))||new Set(requested).size!==requested.length)throw Error('Graph product not selected');
}
async function snapshot(db,scope,requested){
 const productRows=await db.prepare("SELECT id,name,revision,review_status,ingredients_json FROM products WHERE review_status='verified' AND id IN ("+scope.products.map(()=>'?').join(',')+")").bind(...scope.products.map(p=>p.id)).all();
 const byId=new Map(productRows.results.map(row=>[row.id,row])),all=[];
 for(const expected of scope.products){const row=byId.get(expected.id);if(!row||row.revision!==expected.revision||typeof row.name!=='string'||!row.name.trim()||row.name.length>250)throw Error('Knowledge graph context changed');all.push(row);}
 const products=all.filter(p=>requested.includes(p.id));
 const names=[],productNames=new Map();let incompleteLists=0;
 for(const p of products){let list;try{list=JSON.parse(p.ingredients_json);}catch{}const exact=[];let incomplete=!Array.isArray(list)||!list.length;
 if(Array.isArray(list)){if(list.length>200)throw Error('Invalid graph ingredient context');for(const item of list){if(typeof item!=='string'||item.length>150||!normalizeIngredient(item)){incomplete=true;continue;}exact.push(normalizeIngredient(item));names.push(item);}}
 if(incomplete)incompleteLists++;productNames.set(p.id,[...new Set(exact)]);
 }
 const unique=[...new Set(names.map(normalizeIngredient))];
 const lookup=unique.slice(0,50),records=[];
 if(lookup.length){const rows=await db.prepare("SELECT id,inci_name,normalized_name,source_url,facts_json FROM ingredient_knowledge WHERE review_status='verified' AND normalized_name IN ("+lookup.map(()=>'?').join(',')+") ORDER BY id").bind(...lookup).all();
 for(const row of rows.results){let facts;try{facts=JSON.parse(row.facts_json);}catch{}const source=safeSource(row.source_url);if(ID.test(row.id)&&typeof row.inci_name==='string'&&row.inci_name.length<=120&&lookup.includes(normalizeIngredient(row.inci_name))&&row.normalized_name===normalizeIngredient(row.inci_name)&&source&&facts&&typeof facts==='object'&&!Array.isArray(facts))records.push({id:row.id,name:row.inci_name,source,facts});}
 }
 const evidence=(scope.evidenceIds.length?await retrieveEvidence(db,all):[]).filter(e=>scope.evidenceIds.includes(e.id)).sort((a,b)=>a.id.localeCompare(b.id));
 if(evidence.some(e=>!safeSource(e.source))||scope.evidenceIds.some(id=>!evidence.some(e=>e.id===id)))throw Error('Knowledge graph evidence context changed');
 const compatibility=await checkCompatibility(db,records);compatibility.precautions.sort((a,b)=>serialized(a).localeCompare(serialized(b)));
 return {all,products,productNames:[...productNames],records,evidence,compatibility,coverage:{productsRequested:products.length,ingredientsRequested:unique.length,ingredientsLookedUp:Math.min(unique.length,50),ingredientsMatched:records.length,unresolvedIngredients:unique.length-records.length,incompleteLists,ingredientLookupLimited:unique.length>50}};
}
/** A bounded relational view of already authorized catalog knowledge; no model or new claims. */
export async function getSelectedKnowledgeGraph(db,scope,requestedProductIds){
 validate(scope,requestedProductIds);
 const initial=await snapshot(db,scope,requestedProductIds);
 const graph={nodes:[],edges:[],coverage:initial.coverage,truncated:{nodes:0,edges:0,interactionLookup:initial.compatibility.truncated===true},limitation:explanation};
 const nodes=new Map(),edges=[];
 for(const p of initial.products)nodes.set('p:'+p.id,{id:'p:'+p.id,kind:'product',name:clean(p.name),revision:p.revision});
 for(const record of initial.records)nodes.set('i:'+record.id,{id:'i:'+record.id,kind:'ingredient',name:clean(record.name),source:safeSource(record.source)});
 for(const p of initial.products){const names=new Map(initial.productNames).get(p.id);for(const record of initial.records)if(names.includes(normalizeIngredient(record.name)))edges.push({from:'p:'+p.id,relation:'contains',to:'i:'+record.id});}
 for(const e of initial.evidence.filter(e=>requestedProductIds.includes(e.productId))){const id='e:'+e.id;nodes.set(id,{id,kind:'evidence',type:e.type,scope:e.scope,claim:clean(e.claim),source:safeSource(e.source),methodologyStatus:e.methodologyStatus});edges.push({from:'p:'+e.productId,relation:'supported_by',to:id});}
 for(const precaution of initial.compatibility.precautions){const source=safeSource(precaution.source_url);if(source&&nodes.has('i:'+precaution.ingredient_a)&&nodes.has('i:'+precaution.ingredient_b))edges.push({from:'i:'+precaution.ingredient_a,relation:'recorded_precaution',to:'i:'+precaution.ingredient_b,precaution:clean(precaution.precaution),source});}
 // Keep whole nodes/claims/relationships. Never clip scientific statements or URLs.
 // Budget a pessimistic omission count up front so counters cannot break the limit.
 graph.truncated.nodes=nodes.size;graph.truncated.edges=edges.length;
 const accepted=new Set();
 for(const product of initial.products){const node=nodes.get('p:'+product.id);if(JSON.stringify({...graph,nodes:[...graph.nodes,node]}).length>LIMIT)throw Error('Graph identity exceeds safe context bound');graph.nodes.push(node);accepted.add(node.id);}
 const prioritized=[...edges.filter(e=>e.relation==='recorded_precaution'),...edges.filter(e=>e.relation!=='recorded_precaution')];
 for(const edge of prioritized){const additions=[edge.from,edge.to].filter((id,index,list)=>!accepted.has(id)&&list.indexOf(id)===index).map(id=>nodes.get(id));
 const proposal={...graph,nodes:[...graph.nodes,...additions],edges:[...graph.edges,edge]};
 if(additions.some(node=>!node)||proposal.nodes.length>60||proposal.edges.length>100||JSON.stringify(proposal).length>LIMIT){
 if(edge.relation==='recorded_precaution')throw Error('Knowledge graph precaution exceeds safe context bound');
 continue;
 }
 graph.nodes.push(...additions);for(const node of additions)accepted.add(node.id);graph.edges.push(edge);
 }
 graph.truncated.nodes=nodes.size-graph.nodes.length;graph.truncated.edges=edges.length-graph.edges.length;
 if(JSON.stringify(graph).length>LIMIT)throw Error('Graph exceeds safe context bound');
 const latest=await snapshot(db,scope,requestedProductIds);if(serialized(latest)!==serialized(initial))throw Error('Knowledge graph context changed');
 return graph;
}
/** Sources and IDs may contain long scientific identifiers; all prose is contact-redacted. */
export function knowledgeGraphResultSafe(graph){
 const exact=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
 const nonnegative=value=>Number.isSafeInteger(value)&&value>=0;
 if(!exact(graph,['nodes','edges','coverage','truncated','limitation'])||graph.limitation!==explanation||JSON.stringify(graph).length>LIMIT||!Array.isArray(graph.nodes)||graph.nodes.length>60||!Array.isArray(graph.edges)||graph.edges.length>100)return false;
 if(!exact(graph.coverage,['productsRequested','ingredientsRequested','ingredientsLookedUp','ingredientsMatched','unresolvedIngredients','incompleteLists','ingredientLookupLimited'])||Object.entries(graph.coverage).some(([key,value])=>key==='ingredientLookupLimited'?typeof value!=='boolean':!nonnegative(value)))return false;
 if(!exact(graph.truncated,['nodes','edges','interactionLookup'])||!nonnegative(graph.truncated.nodes)||!nonnegative(graph.truncated.edges)||typeof graph.truncated.interactionLookup!=='boolean')return false;
 const ids=new Set();for(const node of graph.nodes){
 if(!node||typeof node.id!=='string'||! /^(p|i|e):[A-Za-z0-9_-]{1,80}$/.test(node.id)||ids.has(node.id))return false;
 if(node.kind==='product'){if(!exact(node,['id','kind','name','revision'])||!node.id.startsWith('p:')||typeof node.name!=='string'||!node.name.trim()||node.name.length>250||!Number.isSafeInteger(node.revision)||node.revision<1)return false;}
 else if(node.kind==='ingredient'){if(!exact(node,['id','kind','name','source'])||!node.id.startsWith('i:')||typeof node.name!=='string'||!node.name.trim()||node.name.length>120||!safeSource(node.source))return false;}
 else if(node.kind==='evidence'){if(!exact(node,['id','kind','type','scope','claim','source','methodologyStatus'])||!node.id.startsWith('e:')||!['manufacturer','label','regulatory','peer_reviewed'].includes(node.type)||typeof node.scope!=='string'||typeof node.claim!=='string'||!node.claim.trim()||node.claim.length>500||!safeSource(node.source)||![null,'low_concern','some_concern'].includes(node.methodologyStatus))return false;}
 else return false;ids.add(node.id);
 }
 for(const edge of graph.edges){
 if(!edge||!ids.has(edge.from)||!ids.has(edge.to))return false;
 if(edge.relation==='contains'){if(!exact(edge,['from','relation','to'])||!edge.from.startsWith('p:')||!edge.to.startsWith('i:'))return false;}
 else if(edge.relation==='supported_by'){if(!exact(edge,['from','relation','to'])||!edge.from.startsWith('p:')||!edge.to.startsWith('e:'))return false;}
 else if(edge.relation==='recorded_precaution'){if(!exact(edge,['from','relation','to','precaution','source'])||!edge.from.startsWith('i:')||!edge.to.startsWith('i:')||typeof edge.precaution!=='string'||!edge.precaution.trim()||!safeSource(edge.source))return false;}
 else return false;
 }
 const prose={...graph,nodes:graph.nodes.map(({id,source,...node})=>node),edges:graph.edges.map(({from,to,source,...edge})=>edge)};return clean(JSON.stringify(prose))===JSON.stringify(prose);
}
