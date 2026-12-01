export const POLICY_VERSION='cosmetic-v2';
export async function evidenceFingerprint(product,evidence){
 const rows=evidence.filter(e=>e.productId===product.id&&e.revision===product.revision).sort((a,b)=>a.id.localeCompare(b.id));
 const data=JSON.stringify([product.id,product.revision,product.ingredients_json??null,rows.map(e=>[e.id,e.source,e.claim,e.type,e.scope??null,e.methodologyStatus??null,e.comparison?['direction','claimKey','population','concentration','outcome','duration'].map(k=>e.comparison[k]??null):null])]);
 const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(data));
 return Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('');
}
export async function retrieveAnalyses(db,products,evidence){
 const analyses=[];
 for(const product of products){
 const hash=await evidenceFingerprint(product,evidence);
 const row=await db.prepare("SELECT analysis_json FROM product_analysis WHERE product_id=? AND product_revision=? AND evidence_hash=? AND policy_version=? AND review_status='verified'").bind(product.id,product.revision,hash,POLICY_VERSION).first();
 if(!row||typeof row.analysis_json!=='string'||row.analysis_json.length>6000)continue;
 try{const analysis=JSON.parse(row.analysis_json);if(analysis&&typeof analysis==='object'&&!Array.isArray(analysis))analyses.push({productId:product.id,revision:product.revision,analysis});}catch{}
 }
 return analyses;
}
