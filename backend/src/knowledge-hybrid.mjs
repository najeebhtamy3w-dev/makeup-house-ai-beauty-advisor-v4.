import {readKnowledgeVector,storeKnowledgeVector} from './embedding-cache.mjs';
import {rankVectors,fuseRanks} from './vector-retrieval.mjs';
// Caller supplies only currently authorized, verified knowledge records.
// embed must enforce budget, consent and provider policy.
export async function retrieveHybridKnowledge(db,{query,records,model,lexicalIds=[],embed,limit=5}){
 if(typeof query!=='string'||!query.trim()||query.length>2000||!Array.isArray(records)||records.length>15||typeof model!=='string'||!model||typeof embed!=='function'||!Number.isInteger(limit)||limit<1||limit>15)throw Error('Invalid knowledge retrieval');
 const seen=new Set();
 const candidates=records.map(r=>{if(!r||r.verified!==true||typeof r.id!=='string'||seen.has(r.id))throw Error('Unverified or duplicate knowledge');seen.add(r.id);return {id:r.id,revision:r.revision,text:r.text,model};});
 if(!candidates.length)return [];
 const vectors=await Promise.all(candidates.map(r=>readKnowledgeVector(db,r)));
 const missing=candidates.map((r,i)=>i).filter(i=>!vectors[i]);
 const result=await embed([query,...missing.map(i=>candidates[i].text)]);
 if(result?.model!==model||!Array.isArray(result.vectors)||result.vectors.length!==missing.length+1)throw Error('Embedding mismatch');
 const q=result.vectors[0];
 if(!Array.isArray(q)||!q.length||q.length>4096||!q.every(Number.isFinite)||!q.some(x=>x!==0))throw Error('Invalid query vector');
 for(const [j,i] of missing.entries()){const v=result.vectors[j+1];if(!Array.isArray(v)||v.length!==q.length||!v.every(Number.isFinite)||!v.some(x=>x!==0))throw Error('Invalid knowledge vector');vectors[i]=v;}
 for(const i of missing)await storeKnowledgeVector(db,candidates[i],vectors[i]);
 const semantic=rankVectors(q,candidates.map((r,i)=>({id:r.id,model,vector:vectors[i]})),{model,limit});
 return fuseRanks([semantic.map(r=>r.id),lexicalIds.filter(id=>seen.has(id))],limit);
}
