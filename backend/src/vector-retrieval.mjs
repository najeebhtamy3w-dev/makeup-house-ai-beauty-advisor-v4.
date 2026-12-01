// Provider-neutral cosine ranking. Vectors must originate from the same embedding model.
export function cosine(a,b){
 if(!Array.isArray(a)||!Array.isArray(b)||!a.length||a.length!==b.length||a.length>4096)return null;
 let dot=0,aa=0,bb=0;
 for(let i=0;i<a.length;i++){const x=a[i],y=b[i];if(!Number.isFinite(x)||!Number.isFinite(y))return null;dot+=x*y;aa+=x*x;bb+=y*y;}
 const norm=Math.sqrt(aa)*Math.sqrt(bb);
 return norm>0&&Number.isFinite(norm)&&Number.isFinite(dot)?Math.max(-1,Math.min(1,dot/norm)):null;
}
export function rankVectors(query,records,{model,limit=3,minScore=0.35}={}){
 if(typeof model!=='string'||!model||!Array.isArray(records)||!Number.isInteger(limit)||limit<1||limit>60||!Number.isFinite(minScore)||minScore< -1||minScore>1)return [];
 return records.filter(r=>r&&r.model===model&&typeof r.id==='string').map(r=>({id:r.id,score:cosine(query,r.vector)})).filter(r=>r.score!==null&&r.score>=minScore).sort((a,b)=>b.score-a.score||a.id.localeCompare(b.id)).slice(0,limit);
}
// Reciprocal rank fusion combines lexical and semantic rankings without comparing raw scores.
export function fuseRanks(lists,limit=3){
 if(!Array.isArray(lists)||!Number.isInteger(limit)||limit<1||limit>60)return [];
 const scores=new Map();
 for(const list of lists){if(!Array.isArray(list))continue;const seen=new Set();for(const [i,id] of list.entries()){if(typeof id!=='string'||seen.has(id))continue;seen.add(id);scores.set(id,(scores.get(id)||0)+1/(60+i+1));}}
 return [...scores].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0])).slice(0,limit).map(([id])=>id);
}
