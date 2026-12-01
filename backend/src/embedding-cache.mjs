// Cache only public, verified knowledge. Never persist customer or conversation vectors here.
export async function knowledgeEmbeddingKey({id,revision,model,text}){
 if(typeof id!=='string'||!id||!Number.isSafeInteger(revision)||revision<1||typeof model!=='string'||!model||typeof text!=='string'||!text.trim()||text.length>2000)throw Error('Invalid knowledge identity');
 const bytes=new TextEncoder().encode(JSON.stringify(['knowledge-v1',id,revision,model,text]));
 return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
}
export function validCachedVector(v){
 return Array.isArray(v)&&v.length>0&&v.length<=4096&&v.every(Number.isFinite)&&v.some(x=>x!==0);
}
export async function readKnowledgeVector(db,record){
 const key=await knowledgeEmbeddingKey(record);
 const row=await db.prepare('SELECT vector_json FROM knowledge_embeddings WHERE cache_key=? AND model=?').bind(key,record.model).first();
 if(!row)return null;
 try{const v=JSON.parse(row.vector_json);return validCachedVector(v)?v:null;}catch{return null;}
}
export async function storeKnowledgeVector(db,record,vector){
 if(!validCachedVector(vector))throw Error('Invalid vector');
 const key=await knowledgeEmbeddingKey(record);
 await db.prepare('INSERT INTO knowledge_embeddings(cache_key,model,vector_json) VALUES(?,?,?) ON CONFLICT(cache_key) DO NOTHING').bind(key,record.model,JSON.stringify(vector)).run();
}
