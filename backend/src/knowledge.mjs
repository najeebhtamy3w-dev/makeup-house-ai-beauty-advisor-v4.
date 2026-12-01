import {validateComparison} from './evidence-conflict.mjs';
import {assessMethodology} from './methodology-review.mjs';
export function evidenceScope(type){
 switch(type){
 case 'regulatory':return 'regulatory_statement_not_clinical_efficacy';
 case 'peer_reviewed':return 'research_claim_quality_not_assessed';
 case 'manufacturer':return 'manufacturer_claim_not_independent';
 case 'label':return 'label_information_not_efficacy';
 default:return null;
 }
}
export async function retrieveEvidence(db,products){
 const evidence=[];
 const seen=new Set();
 for(const p of products){
 const rows=await db.prepare("SELECT id,product_id,product_revision,source_url,claim,evidence_type,methodology_json,comparison_json FROM product_evidence WHERE product_id=? AND product_revision=? AND review_status='verified' ORDER BY CASE evidence_type WHEN 'regulatory' THEN 0 WHEN 'peer_reviewed' THEN 1 ELSE 2 END,id LIMIT 8").bind(p.id,p.revision).all();
 for(const row of rows.results){
 if(typeof row.id!=='string'||!row.id.trim()||seen.has(row.id)||typeof row.claim!=='string'||!row.claim.trim()||row.claim.length>500)continue;
 const scope=evidenceScope(row.evidence_type);if(!scope)continue;
 let methodology=null;
 if(row.evidence_type==='peer_reviewed'){
 try{methodology=assessMethodology(JSON.parse(row.methodology_json)?.findings);}catch{}
 if(!methodology||!['low_concern','some_concern'].includes(methodology.status))continue;
 }
 let url;try{url=new URL(row.source_url)}catch{continue;}
 if(url.protocol!=='https:'||url.username||url.password)continue;
 let comparison=null;try{comparison=validateComparison(JSON.parse(row.comparison_json));}catch{}
 seen.add(row.id);
 evidence.push({id:row.id,productId:p.id,revision:p.revision,source:url.href,claim:row.claim,type:row.evidence_type,scope,methodologyStatus:methodology?.status??null,...(comparison?{comparison}:{})});
 }
 }
 return evidence;
}
