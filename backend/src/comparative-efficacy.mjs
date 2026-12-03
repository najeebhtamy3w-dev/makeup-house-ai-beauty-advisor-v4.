import {validateComparison,normalizeEvidenceContext} from './evidence-conflict.mjs';
export function comparativeEvidenceContext(products,evidence){
 if(products.length<2)return null;
 const ids=new Set(products.map(p=>p.id));
 const groups=new Map();
 for(const e of evidence){
 if(!ids.has(e.productId)||e.type!=='peer_reviewed'||!['low_concern','some_concern'].includes(e.methodologyStatus))continue;
 const c=validateComparison(e.comparison);
 if(!c)continue;
 const fields=[c.claimKey,c.population,c.concentration,c.outcome,c.duration].map(normalizeEvidenceContext);
 if(fields.some(v=>!v||v==='unknown'))continue;
 const key=JSON.stringify(fields);
 if(!groups.has(key))groups.set(key,[]);
 groups.get(key).push({id:e.id,productId:e.productId,direction:c.direction,methodology:e.methodologyStatus});
 }
 const comparable=[...groups.entries()].filter(([,rows])=>new Set(rows.map(r=>r.productId)).size>1).slice(0,5).map(([key,records])=>({context:JSON.parse(key),records}));
 return {status:comparable.length?'indirect_evidence_context':'insufficient_comparable_evidence',groups:comparable,instruction:'Compare evidence quality and relevance to the individual profile and goals, not assumed effect magnitude. Matching study contexts do not prove head-to-head superiority. Explain uncertainty and opposing findings. Do not infer a winner from evidence counts or ingredient names.'};
}
