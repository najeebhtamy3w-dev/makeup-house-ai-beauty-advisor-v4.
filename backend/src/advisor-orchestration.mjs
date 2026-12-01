export function scientificReviewContext({products=[],evidence=[],conflicts=[],ingredients={}}){
 const conflictingIds=[...new Set(conflicts.flatMap(c=>[...c.supports,...c.opposes]))];
 const tasks=[
 {specialty:'safety',status:'required',instruction:'Assess reported symptoms and uncertainty; no diagnosis.'},
 {specialty:'evidence',status:evidence.length?'available':'insufficient',instruction:'Use verified claims only; preserve source scope and methodology.'},
 {specialty:'product_identity',status:products.length?'available':'not_selected',instruction:'Never infer product identity or formulation.'},
 {specialty:'ingredient_compatibility',status:ingredients.compatibility?.status??'insufficient_identity',instruction:'Absence of a rule is not evidence of compatibility.'},
 {specialty:'scientific_review',status:conflictingIds.length?'conflict_detected':'no_structured_conflict_detected',instruction:'Do not present conflicting claims as established conclusions.'}
 ];
 return {tasks,conflictingIds,executionMode:'single_model_structured_specialties'};
}
export function applyScientificReview(validated,review){
 const blocked=new Set(review.conflictingIds);
 const claims=validated.claims.filter(c=>!c.evidenceIds.some(id=>blocked.has(id)));
 const limitations=[...new Set(validated.limitations)];
 if(blocked.size)limitations.unshift('توجد أدلة علمية متعارضة ضمن البيانات المتاحة؛ لا يمكن اعتماد نتيجة قطعية بشأنها.');
 return {...validated,claims,limitations:[...new Set(limitations)].slice(0,8)};
}
