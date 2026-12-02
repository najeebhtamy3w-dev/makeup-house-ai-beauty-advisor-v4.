import {localAvailability,inventoryTool,inventoryResultSafe} from './inventory.mjs';
import {compareScientificProducts} from './product-comparison.mjs';
import {discoverGeneralKnowledge} from './general-knowledge.mjs';
import {redactContact} from './privacy.mjs';
import {retrieveIngredientKnowledge} from './ingredient-knowledge.mjs';
import {checkCompatibility} from './ingredient-compatibility.mjs';
import {retrieveEvidence} from './knowledge.mjs';
export const semanticTools=[{type:'function',function:{name:'search_verified_products',description:'Find verified catalog product identities by name or brand. Never infer identity from a vague reference.',parameters:{type:'object',properties:{query:{type:'string'}},required:['query'],additionalProperties:false}}}];
semanticTools.push({type:'function',function:{name:'lookup_verified_ingredient',description:'Scientific ingredient specialist: retrieve reviewed INCI facts and source for an exact ingredient name. Missing records are not evidence of safety or efficacy.',parameters:{type:'object',properties:{query:{type:'string'}},required:['query'],additionalProperties:false}}});
semanticTools.push({type:'function',function:{name:'check_ingredient_interactions',description:'Formulation specialist: check reviewed interaction precautions for two to five exact INCI names. No rule does not imply safety.',parameters:{type:'object',properties:{names:{type:'array',items:{type:'string'},minItems:2,maxItems:5}},required:['names'],additionalProperties:false}}});
semanticTools.push({type:'function',function:{name:'review_selected_product_evidence',description:'Evidence specialist: retrieve reviewed evidence for an explicitly selected product only. Respect evidence scope and methodology.',parameters:{type:'object',properties:{productId:{type:'string'}},required:['productId'],additionalProperties:false}}});
semanticTools.push({type:'function',function:{name:'search_general_knowledge',description:'Global knowledge specialist: discover reviewed background ingredient facts. Never treat candidates as product identities or safety evidence.',parameters:{type:'object',properties:{query:{type:'string'}},required:['query'],additionalProperties:false}}});
semanticTools.push({type:'function',function:{name:'compare_selected_products',description:'Compare recorded ingredients and authorized evidence metadata for selected verified products. Identify gaps in efficacy and individual suitability; never infer a winner.',parameters:{type:'object',properties:{productIds:{type:'array',items:{type:'string'},minItems:2,maxItems:5}},required:['productIds'],additionalProperties:false}}});
semanticTools.push(inventoryTool);
export function availableSemanticTools(env){return semanticTools.filter(tool=>tool.function.name!=='check_local_availability'||env.AI_INVENTORY_TOOLS_ENABLED==='true');}
export async function executeSemanticTool(db,call,scope={}){
 if(!semanticTools.some(t=>t.function.name===call?.function?.name))throw new Error('Unknown tool');
 const raw=call.function.arguments;
 if(typeof raw!=='string'||raw.length>1000)throw new Error('Invalid tool arguments');
 const args=JSON.parse(raw);
 if(call.function.name==='check_local_availability'){
 if(scope.inventoryEnabled!==true||!args||typeof args!=='object'||Array.isArray(args)||Object.keys(args).length!==1||typeof args.productId!=='string')throw Error('Invalid inventory scope');
 const selected=scope.products?.find(p=>p.id===args.productId);if(!selected)throw Error('Product not selected');
 const result=await localAvailability(db,args.productId);
 if(!inventoryResultSafe(result)||result.productRevision!==selected.revision)throw Error('Inventory context unavailable or changed');
 return result;
 }
 if(call.function.name==='compare_selected_products'){
 if(!args||Object.keys(args).length!==1||!Array.isArray(scope.products))throw Error('Invalid comparison scope');
 return compareScientificProducts(db,scope.products,args.productIds,scope.evidenceIds??[]);
 }
 if(call.function.name==='review_selected_product_evidence'){
 if(!args||Object.keys(args).length!==1||typeof args.productId!=='string'||!Array.isArray(scope.products))throw new Error('Invalid evidence scope');
 const product=scope.products.find(p=>p.id===args.productId);
 if(!product)throw new Error('Product not selected');
 const evidence=await retrieveEvidence(db,[product]);
 return {evidence:evidence.filter(e=>scope.evidenceIds?.includes(e.id)).slice(0,3),limitation:'Only previously authorized evidence; no new product claims or inference of efficacy.'};
 }
 if(call.function.name==='check_ingredient_interactions'){
 if(!args||Object.keys(args).length!==1||!Array.isArray(args.names)||args.names.length<2||args.names.length>5||args.names.some(n=>typeof n!=='string'||n.trim().length<2||n.length>100||redactContact(n)!==n))throw new Error('Invalid ingredient names');
 const records=await retrieveIngredientKnowledge(db,args.names);
 const result=await checkCompatibility(db,records);
 if(JSON.stringify(result).length>3000)return {status:'insufficient_context',limitation:'Interaction results exceed context limit; no safety conclusion.'};
 return {...result,requested:args.names.length,matched:records.length,limitation:'Incomplete identity or absence of a rule cannot establish compatibility or individual safety.'};
 }
 if(!args||Object.keys(args).length!==1||typeof args.query!=='string'||args.query.trim().length<2||args.query.length>100||redactContact(args.query)!==args.query)throw new Error('Invalid query');
 if(call.function.name==='search_general_knowledge'){
 const records=await discoverGeneralKnowledge(db,args.query);
 const bounded=[];
 for(const record of records){if(JSON.stringify([...bounded,record]).length<=2800)bounded.push(record);}
 return {records:bounded,limitation:'Reviewed background facts only; not product-specific evidence or proof of individual safety.'};
 }
 if(call.function.name==='lookup_verified_ingredient'){
 const records=await retrieveIngredientKnowledge(db,[args.query]);
 if(JSON.stringify(records).length>3000)return {records:[],limitation:'Ingredient record exceeds safe context limit.'};
 return {records,limitation:'General ingredient knowledge only; not evidence for a specific product, concentration, formulation or individual safety.'};
 }
 const q='%'+args.query.trim().replace(/[\\%_]/g,x=>'\\'+x)+'%';
 const rows=await db.prepare("SELECT id,name,brand,variant FROM products WHERE review_status='verified' AND (name LIKE ? ESCAPE '\\' OR brand LIKE ? ESCAPE '\\') ORDER BY id LIMIT 8").bind(q,q).all();
 return {candidates:rows.results,limitation:'Candidate identities only; require explicit selection before product-specific claims.'};
}
