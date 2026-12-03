import {inspectIngredientKnowledge} from './deep-ingredient-knowledge.mjs';
import {redactContact} from './privacy.mjs';
import {normalizeIngredient} from './ingredient-knowledge.mjs';
import {retrieveEvidence} from './knowledge.mjs';
export function compareVerifiedProducts(products,ids){
 if(!Array.isArray(ids)||ids.length<2||ids.length>5||new Set(ids).size!==ids.length||ids.some(id=>typeof id!=='string'))throw Error('Invalid comparison selection');
 const selected=ids.map(id=>products.find(p=>p.id===id));
 if(selected.some(p=>!p))throw Error('Product not selected');
 return {products:selected.map(p=>({id:p.id,name:p.name,brand:p.brand,variant:p.variant})),limitation:'Identity attributes only. Comparative efficacy, concentration and suitability require reviewed evidence; no winner inferred.'};
}

function ingredients(p){
 try{const a=JSON.parse(p.ingredients_json);if(!Array.isArray(a)||!a.length||a.length>200||a.some(x=>typeof x!=='string'||!normalizeIngredient(x)||x.length>120))return null;return [...new Set(a.map(normalizeIngredient))];}catch{return null;}
}
async function reviewedIdentityOverlap(db,lists,cache){
 if(lists.length>3)return {status:'scope_limit',common:[]};
 const identities=await Promise.all(lists.map(async list=>{
  const candidates=(list??[]).slice(0,8).filter(x=>!/[\u0000-\u001f]/u.test(x)&&redactContact(x)===x);
  const resolved=await Promise.all(candidates.map(n=>inspectIngredientKnowledge(db,n,cache)));
  return {list,known:resolved.filter(r=>r.identity).map(r=>({id:r.identity.id,inci:r.identity.inci}))};
 }));
 const common=[...new Map(identities[0].known.map(x=>[x.id,x])).values()]
  .filter(x=>identities.every(p=>p.known.some(k=>k.id===x.id))).slice(0,5);
 const covered=identities.every(p=>p.list&&p.list.length===p.known.length);
 return {status:covered?'resolved_within_sample':'partial',common};
}
export async function compareScientificProducts(db,products,ids,evidenceIds=[],{ingredientDossiers}={}){
 const identity=compareVerifiedProducts(products,ids);
 const selected=ids.map(id=>products.find(p=>p.id===id));
 const lists=selected.map(ingredients);
 const complete=lists.every(x=>x!==null);
 const common=complete?lists[0].filter(n=>lists.every(l=>l.includes(n))):[];
 const evidence=(await retrieveEvidence(db,selected)).filter(e=>evidenceIds.includes(e.id));
 const result={products:identity.products.map((p,i)=>({...p,ingredientListStatus:lists[i]?'recorded':'unknown',ingredients:lists[i]?.slice(0,20)??[],ingredientListTruncated:(lists[i]?.length??0)>20,uniqueRecordedIngredients:complete?lists[i].filter(n=>lists.every((l,j)=>i===j||!l.includes(n))).slice(0,10):[],evidence:evidence.filter(e=>e.productId===p.id).map(e=>({id:e.id,type:e.type,scope:e.scope,methodologyStatus:e.methodologyStatus,comparison:e.comparison})).slice(0,3)})),commonRecordedIngredients:common.slice(0,20),commonListTruncated:common.length>20,efficacyStatus:'no_comparative_conclusion',suitabilityStatus:'requires_individual_context_and_review',limitation:'Recorded ingredient overlap does not establish concentration, efficacy, compatibility or individual suitability. Evidence IDs refer to authorized context; no winner inferred. Missing or truncated data must not be interpreted as absence.'};
 if(ingredientDossiers)result.reviewedIdentityOverlap=await reviewedIdentityOverlap(db,lists,ingredientDossiers);
 if(JSON.stringify(result).length>3200)return {...identity,status:'insufficient_context',limitation:'Scientific comparison exceeds safe context limit; request fewer products. No efficacy or suitability conclusion.'};
 return result;
}
