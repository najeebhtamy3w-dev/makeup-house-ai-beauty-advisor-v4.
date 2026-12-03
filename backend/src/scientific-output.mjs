const bounded=(v,n)=>typeof v==='string'&&v.trim().length>0&&v.length<=n;
export function validateScientificOutput(raw,products=[],evidence=[]){
 if(typeof raw!=='string'||raw.length>12000)return null;
 let a;try{a=JSON.parse(raw)}catch{return null;}
 if(!a||typeof a!=='object'||Array.isArray(a)||Object.keys(a).some(k=>!['kind','answer','claims','limitations'].includes(k)))return null;
 if(!['advice','clarification','referral','out_of_scope'].includes(a.kind)||!bounded(a.answer,3000)||!Array.isArray(a.claims)||a.claims.length>12||!Array.isArray(a.limitations)||a.limitations.length>8||!a.limitations.every(x=>bounded(x,400)))return null;
 const revisions=new Map(products.map(p=>[p.id,p.revision])), refs=new Map(evidence.map(e=>[e.id,e]));
 if(refs.size!==evidence.length)return null;
 const seen=new Set();
 for(const c of a.claims){
 if(!c||typeof c!=='object'||Array.isArray(c)||Object.keys(c).some(k=>!['text','productId','evidenceIds'].includes(k))||!bounded(c.text,500)||!Number.isSafeInteger(revisions.get(c.productId))||revisions.get(c.productId)<1||!Array.isArray(c.evidenceIds)||!c.evidenceIds.length||c.evidenceIds.length>8||!c.evidenceIds.every(id=>refs.get(id)?.productId===c.productId&&refs.get(id).revision===revisions.get(c.productId)))return null;
 // Product-specific statements must reproduce a reviewed claim verbatim.
 if(c.evidenceIds.length!==1||refs.get(c.evidenceIds[0])?.claim!==c.text)return null;
 if(seen.has(c.evidenceIds[0]))return null;
 seen.add(c.evidenceIds[0]);
 }
 if(a.kind!=='advice'&&a.claims.length)return null;
 return a;
}
