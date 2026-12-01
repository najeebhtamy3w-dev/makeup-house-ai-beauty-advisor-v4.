import {redactContact} from './privacy.mjs';
import {retrieveIngredientKnowledge} from './ingredient-knowledge.mjs';
export const semanticTools=[{type:'function',function:{name:'search_verified_products',description:'Find verified catalog product identities by name or brand. Never infer identity from a vague reference.',parameters:{type:'object',properties:{query:{type:'string'}},required:['query'],additionalProperties:false}}}];
semanticTools.push({type:'function',function:{name:'lookup_verified_ingredient',description:'Scientific ingredient specialist: retrieve reviewed INCI facts and source for an exact ingredient name. Missing records are not evidence of safety or efficacy.',parameters:{type:'object',properties:{query:{type:'string'}},required:['query'],additionalProperties:false}}});
export async function executeSemanticTool(db,call){
 if(!semanticTools.some(t=>t.function.name===call?.function?.name))throw new Error('Unknown tool');
 const raw=call.function.arguments;
 if(typeof raw!=='string'||raw.length>1000)throw new Error('Invalid tool arguments');
 const args=JSON.parse(raw);
 if(!args||Object.keys(args).length!==1||typeof args.query!=='string'||args.query.trim().length<2||args.query.length>100||redactContact(args.query)!==args.query)throw new Error('Invalid query');
 if(call.function.name==='lookup_verified_ingredient'){
 const records=await retrieveIngredientKnowledge(db,[args.query]);
 if(JSON.stringify(records).length>3000)return {records:[],limitation:'Ingredient record exceeds safe context limit.'};
 return {records,limitation:'General ingredient knowledge only; not evidence for a specific product, concentration, formulation or individual safety.'};
 }
 const q='%'+args.query.trim().replace(/[\\%_]/g,x=>'\\'+x)+'%';
 const rows=await db.prepare("SELECT id,name,brand,variant FROM products WHERE review_status='verified' AND (name LIKE ? ESCAPE '\\' OR brand LIKE ? ESCAPE '\\') ORDER BY id LIMIT 8").bind(q,q).all();
 return {candidates:rows.results,limitation:'Candidate identities only; require explicit selection before product-specific claims.'};
}
