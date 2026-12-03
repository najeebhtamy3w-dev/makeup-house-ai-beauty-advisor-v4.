import {detectEvidenceConflicts} from './evidence-conflict.mjs';
import {retrieveEvidence} from './knowledge.mjs';
import {redactContact} from './privacy.mjs';
const rank=e=>e.type==='peer_reviewed'&&e.methodologyStatus==='low_concern'?0:e.type==='peer_reviewed'?1:e.type==='regulatory'?2:e.type==='label'?3:4;
export async function readReviewedEvidenceBrief(db,productId,scope){
 const selected=scope.products?.find(p=>p.id===productId);
 if(!selected||!Array.isArray(scope.evidenceIds))throw Error('Evidence product not selected');
 const all=(await retrieveEvidence(db,[selected])).filter(row=>scope.evidenceIds.includes(row.id)&&redactContact(row.claim)===row.claim);
 const conflicts=detectEvidenceConflicts(all);
 const disputed=new Set(conflicts.flatMap(row=>[...row.supports,...row.opposes]));
 const records=all.filter(row=>!disputed.has(row.id)).sort((a,b)=>rank(a)-rank(b)||a.id.localeCompare(b.id)).slice(0,3)
  .map(({id,revision,claim,scope,type,methodologyStatus})=>({id,revision,claim,scope,type,methodologyStatus}));
 return {productId,revision:selected.revision,records,conflictingEvidenceIds:[...disputed],
  status:records.length?'reviewed_statements_available':disputed.size?'only_conflicting_evidence':'no_reviewed_statements',
  limitation:'Cite only exact supplied statements and their scope. A label is evidence of label contents, not efficacy; even a reviewed study does not prove individual suitability.'};
}
