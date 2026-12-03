// Match typographic variants only; do not equate quantities, units, or study populations.
export function normalizeEvidenceContext(value){return value.normalize('NFKC').trim().replace(/\s+/gu,' ').toLowerCase();}
export function validateComparison(c){
 if(!c||typeof c!=='object'||!['supports','opposes','inconclusive'].includes(c.direction))return null;
 const out={direction:c.direction};
 for(const k of ['claimKey','population','concentration','outcome','duration']){
 if(typeof c[k]!=='string'||!c[k].trim()||c[k].length>200)return null;
 out[k]=c[k].trim();
 }
 return out;
}
export function detectEvidenceConflicts(evidence){
 const groups=new Map();
 for(const e of evidence){
 if(typeof e.id!=='string'||!e.id.trim())continue;
 const c=validateComparison(e.comparison);
 if(!c||!['supports','opposes','inconclusive'].includes(c.direction))continue;
 const fields=[c.claimKey,c.population,c.concentration,c.outcome,c.duration];
 if(typeof e.productId!=='string'||!e.productId.trim())continue;
 if(fields.some(v=>typeof v!=='string'||!v.trim()||v.length>200||normalizeEvidenceContext(v)==='unknown'))continue;
 const key=JSON.stringify([e.productId,...fields.map(normalizeEvidenceContext)]);
 if(!groups.has(key))groups.set(key,{supports:[],opposes:[],inconclusive:[]});
 const ids=groups.get(key)[c.direction];
 if(!ids.includes(e.id))ids.push(e.id);
 }
 return [...groups.entries()].filter(([,g])=>g.supports.length&&g.opposes.length).map(([key,g])=>({context:JSON.parse(key),...g,status:'conflicting',resolution:'requires_scientific_review'}));
}
