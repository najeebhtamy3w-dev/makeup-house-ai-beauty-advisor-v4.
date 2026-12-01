export function scientificReviewContext({products=[],evidence=[],conflicts=[],ingredients={}}){
 const conflictingIds=[...new Set(conflicts.flatMap(c=>[...c.supports,...c.opposes]))];
 const coverage=ingredients.coverageDetails;
 const partial=coverage&&(coverage.incompleteLists>0||coverage.matched<coverage.requested);
 const tasks=[
 {specialty:'safety',status:'required',instruction:'Assess reported symptoms and uncertainty; no diagnosis.'},
 {specialty:'evidence',status:evidence.length?'available':'insufficient',instruction:'Use verified claims only; preserve source scope and methodology.'},
 {specialty:'product_identity',status:products.length?'available':'not_selected',instruction:'Never infer product identity or formulation.'},
 {specialty:'ingredient_compatibility',status:ingredients.compatibility?.status??'insufficient_identity',instruction:'Absence of a rule is not evidence of compatibility.'},
 {specialty:'ingredient_coverage',status:partial?'partial':coverage?.requested>0?'listed_names_matched':'unknown',instruction:'Do not infer full formulation coverage, concentration or safety from matched ingredient names. Explicitly disclose missing ingredient knowledge.'},
 {specialty:'interaction_coverage',status:ingredients.compatibility?.truncated?'partial':'not_reported_truncated',instruction:'A bounded interaction search is not a comprehensive safety assessment.'},
 {specialty:'scientific_review',status:conflictingIds.length?'conflict_detected':'no_structured_conflict_detected',instruction:'Do not present conflicting claims as established conclusions.'}
 ];
 return {tasks,conflictingIds,executionMode:'single_model_structured_specialties'};
}
export function applyScientificReview(validated,review){
 const blocked=new Set(review.conflictingIds);
 const claims=validated.claims.filter(c=>!c.evidenceIds.some(id=>blocked.has(id)));
 const limitations=[...new Set(validated.limitations)];
 if(review.tasks?.some(t=>t.specialty==='ingredient_coverage'&&t.status==='partial'))limitations.unshift('المعرفة المتاحة بالمكونات جزئية؛ لا يمكن تأكيد سلامة التركيبة أو توافقها بالكامل.');
 if(review.tasks?.some(t=>t.specialty==='interaction_coverage'&&t.status==='partial'))limitations.unshift('نتائج البحث عن تفاعلات المكونات محدودة؛ لا تمثل مراجعة شاملة لجميع التفاعلات.');
 if(blocked.size)limitations.unshift('توجد أدلة علمية متعارضة ضمن البيانات المتاحة؛ لا يمكن اعتماد نتيجة قطعية بشأنها.');
 return {...validated,claims,limitations:[...new Set(limitations)].slice(0,8)};
}
