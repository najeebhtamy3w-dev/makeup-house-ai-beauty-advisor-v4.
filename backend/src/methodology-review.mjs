const domains=['bias','sample_size','directness','precision','consistency'];
export function assessMethodology(review){
 if(!review||typeof review!=='object'||Array.isArray(review))return null;
 const findings={};
 for(const key of domains){
 const item=review[key];
 if(!item||!['low_concern','some_concern','high_concern','unknown'].includes(item.status)||typeof item.rationale!=='string'||!item.rationale.trim()||item.rationale.length>1000)return null;
 findings[key]={status:item.status,rationale:item.rationale};
 }
 const statuses=Object.values(findings).map(x=>x.status);
 return {findings,status:statuses.includes('high_concern')?'high_concern':statuses.includes('unknown')?'incomplete':statuses.includes('some_concern')?'some_concern':'low_concern',scope:'reviewer_supplied_not_independently_verified'};
}
