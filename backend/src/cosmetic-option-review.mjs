import {inspectSelectedFormulation} from './formulation-context.mjs';
import {detectEvidenceConflicts,normalizeEvidenceContext} from './evidence-conflict.mjs';
import {retrieveEvidence} from './knowledge.mjs';
import {researchEvidenceMap,researchEvidenceMapSafe} from './multisource-research.mjs';
import {redactContact} from './privacy.mjs';

const goals={
 skin_hydration:{outcome:'skin hydration',domain:'skin',functions:['humectant','emollient','occlusive']},
 hair_conditioning:{outcome:'hair conditioning',domain:'hair',functions:['hair_conditioning']},
 scalp_cleansing:{outcome:'scalp cleansing',domain:'scalp',functions:['surfactant']}
};
const populations={
 unknown:null,healthy_adult_skin:'healthy adult skin',adult_dry_skin:'adult dry skin',adult_hair:'adult hair',adult_scalp:'adult scalp'
};
export const cosmeticGoals=Object.keys(goals),cosmeticPopulations=Object.keys(populations);
const exact=(a,b)=>typeof a==='string'&&typeof b==='string'&&normalizeEvidenceContext(a)===normalizeEvidenceContext(b);
function sourceKey(link){
 try{const url=new URL(link);url.hash='';return url.href.replace(/\/$/,'');}catch{return link;}
}
function evaluateEvidence(rows,goal,population){
 const gaps=new Set();
 const matching=rows.filter(row=>{
  if(row.type!=='peer_reviewed'){gaps.add('non_clinical_source');return false;}
  const c=row.comparison;
  if(!c){gaps.add('context_unrecorded');return false;}
  if(!exact(c.outcome,goal.outcome)){gaps.add('outcome_mismatch');return false;}
  if(!population||!exact(c.population,population)){gaps.add(population?'population_mismatch':'population_unspecified');return false;}
  if([c.claimKey,c.concentration,c.duration].some(v=>['unknown','unspecified','غير معروف'].includes(normalizeEvidenceContext(v)))){gaps.add('study_conditions_unknown');return false;}
  return true;
 });
 const conflicts=detectEvidenceConflicts(matching);
 const disputed=new Set(conflicts.flatMap(x=>[...x.supports,...x.opposes,...x.inconclusive]));
 // Do not count repeated links as corroboration or assume different links are
 // independent studies. Direction is never inferred from wording or title.
 const keyBySource=new Map();
 for(const row of matching){
  const key=sourceKey(row.source);
  if(!keyBySource.has(key))keyBySource.set(key,new Set());
  keyBySource.get(key).add(row.comparison.direction);
 }
 const direct=[],seen=new Set();
 for(const row of matching){
  const key=sourceKey(row.source);
  if(keyBySource.get(key).size>1){gaps.add('inconsistent_source_records');disputed.add(row.id);}
  if(row.methodologyStatus!=='low_concern'){gaps.add('methodology_limits');continue;}
  if(row.comparison.direction==='inconclusive'){gaps.add('inconclusive_evidence');continue;}
  if(disputed.has(row.id)||seen.has(key))continue;
  seen.add(key);
  direct.push({id:row.id,direction:row.comparison.direction});
 }
 const contexts=new Set(matching.filter(row=>direct.some(x=>x.id===row.id)).map(({comparison:c})=>JSON.stringify([c.claimKey,c.concentration,c.duration].map(normalizeEvidenceContext))));
 if(contexts.size>1)gaps.add('study_contexts_differ');
 if(!direct.length)gaps.add('no_direct_low_concern_result');
 return {status:disputed.size?'conflicting':direct.length?'direct_context_available':'insufficient_direct_evidence',
  direct:direct.slice(0,4),conflictingIds:[...disputed].slice(0,8),gaps:[...gaps]};
}

export async function reviewCosmeticOptions(db,input,scope){
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length!==4||
  typeof input.productId!=='string'||!input.productId||!Object.hasOwn(goals,input.goal)||!Object.hasOwn(populations,input.population)||
  typeof input.allowResearch!=='boolean'||!Array.isArray(scope.evidenceIds))throw Error('Invalid cosmetic review plan');
 const chosen=scope.products?.find(p=>p.id===input.productId);
 if(!chosen)throw Error('Product not selected');
 const goal=goals[input.goal], localScope={...scope,ingredientDossiers:scope.ingredientDossiers??new Map()};
 const formulation=await inspectSelectedFormulation(db,chosen.id,localScope);
 const allowed=new Set(scope.evidenceIds);
 const all=(await retrieveEvidence(db,[chosen])).filter(e=>allowed.has(e.id)&&redactContact(e.claim)===e.claim);
 const evidence=evaluateEvidence(all,goal,populations[input.population]);
 const matched=formulation.functionalGroups.filter(g=>goal.functions.includes(g.name));
 let research={status:input.allowResearch?'not_needed':'not_requested'};
 let researchCandidates=[];
 if(input.allowResearch&&evidence.status!=='direct_context_available'){
  if(scope.researchEnabled!==true)research={status:'disabled'};
  else{
   // Only a catalog-linked, reviewed, canonical INCI and fixed public goal
   // leave the system. No conversation, product ID or population goes out.
   const ids=new Set(matched.flatMap(m=>m.ingredientIds));
   const dossiers=await Promise.all(localScope.ingredientDossiers.values());
   const ingredient=dossiers.find(d=>ids.has(d.identity?.id)&&d.provenance?.packId==='mh-cosmetic-curated'&&/^https:\/\/pubchem\.ncbi\.nlm\.nih\.gov\/compound\/[1-9][0-9]{0,11}\/?$/.test(d.identity.source)&&/^[A-Za-z0-9][A-Za-z0-9 -]{1,59}$/.test(d.identity.inci))?.identity.inci;
   if(!ingredient)research={status:'missing_reviewed_research_target'};
   else{
    const key=JSON.stringify([ingredient,goal.outcome]), cache=scope.cosmeticResearchCache;
    if(cache?.has(key))researchCandidates=await cache.get(key);
    else if(cache?.size>=1)research={status:'request_research_limit'};
    else{
     const work=(async()=>{
      const map=await researchEvidenceMap({ingredient,outcome:goal.outcome,design:'any'},scope);
      if(!researchEvidenceMapSafe(map))throw Error('Invalid research result');
      return map;
     })();
     if(cache)cache.set(key,work);
     researchCandidates=await work;
    }
    if(Array.isArray(researchCandidates.records))research={
     status:researchCandidates.records.some(r=>r.status==='unreviewed')?'unreviewed_candidates':'no_usable_candidates',
     sources:researchCandidates.sources,records:researchCandidates.records.slice(0,2).map(({identifiers,status,design,articleAccess,links})=>({identifiers,status,design,articleAccess,link:links[0]?.url}))
    };
   }
  }
 }
 return {productId:chosen.id,revision:formulation.revision,goal:input.goal,domain:goal.domain,
  formulation:{coverage:{listed:formulation.coverage.listed,resolved:formulation.coverage.resolved,truncated:formulation.coverage.truncated},
   reviewedPrecautionCount:formulation.reviewedPrecautionCount,productConcentration:null,productPH:null},
  selectionCriteria:{functionsToConsider:goal.functions,matchedFunctions:matched.map(x=>x.name)},
  evidence,research,individualSuitability:formulation.suitability,recommendation:null,
  limitation:'Functions are selection criteria, not proof of the finished formula. Use exact authorized evidence only for its population, outcome and study conditions. Study independence, personal suitability and efficacy cannot be inferred from discovery or ingredient order.'};
}
