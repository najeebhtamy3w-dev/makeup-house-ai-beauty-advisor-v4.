import {redactContact} from './privacy.mjs';
export const semanticTools=[{type:'function',function:{name:'search_verified_products',description:'Find verified catalog product identities by name or brand. Never infer identity from a vague reference.',parameters:{type:'object',properties:{query:{type:'string'}},required:['query'],additionalProperties:false}}}];
export async function executeSemanticTool(db,call){
 if(call?.function?.name!=='search_verified_products')throw new Error('Unknown tool');
 const raw=call.function.arguments;
 if(typeof raw!=='string'||raw.length>1000)throw new Error('Invalid tool arguments');
 const args=JSON.parse(raw);
 if(!args||Object.keys(args).length!==1||typeof args.query!=='string'||args.query.trim().length<2||args.query.length>100||redactContact(args.query)!==args.query)throw new Error('Invalid query');
 const q='%'+args.query.trim().replace(/[\\%_]/g,x=>'\\'+x)+'%';
 const rows=await db.prepare("SELECT id,name,brand,variant FROM products WHERE review_status='verified' AND (name LIKE ? ESCAPE '\\' OR brand LIKE ? ESCAPE '\\') ORDER BY id LIMIT 8").bind(q,q).all();
 return {candidates:rows.results,limitation:'Candidate identities only; require explicit selection before product-specific claims.'};
}
