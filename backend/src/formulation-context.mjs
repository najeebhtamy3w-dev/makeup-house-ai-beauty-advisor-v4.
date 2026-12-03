import {inspectIngredientKnowledge} from './deep-ingredient-knowledge.mjs';
import {normalizeIngredient} from './ingredient-knowledge.mjs';
import {checkCompatibility} from './ingredient-compatibility.mjs';
import {redactContact} from './privacy.mjs';

function connectedRules(rules){
 const graph=new Map();
 for(const rule of rules){
  for(const [one,other] of [[rule.ingredient_a,rule.ingredient_b],[rule.ingredient_b,rule.ingredient_a]]){
   if(!graph.has(one))graph.set(one,new Set());
   graph.get(one).add(other);
  }
 }
 const visited=new Set(),groups=[];
 for(const start of graph.keys()){
  if(visited.has(start))continue;
  const stack=[start],seen=new Set();
  while(stack.length){const id=stack.pop();if(seen.has(id))continue;seen.add(id);visited.add(id);for(const next of graph.get(id)??[])stack.push(next);}
  groups.push({ingredientIds:[...seen].sort(),reviewedRuleCount:rules.filter(row=>seen.has(row.ingredient_a)&&seen.has(row.ingredient_b)).length});
 }
 return groups;
}
export async function inspectSelectedFormulation(db,productId,scope){
 const selected=scope.products?.find(p=>p.id===productId);
 if(!selected)throw Error('Product not selected');
 const row=await db.prepare("SELECT id,revision,ingredients_json FROM products WHERE id=? AND review_status='verified'").bind(productId).first();
 if(!row||row.revision!==selected.revision)throw Error('Formulation revision changed');
 let raw;try{raw=JSON.parse(row.ingredients_json);}catch{}
 const names=Array.isArray(raw)&&raw.length<=200?[...new Map(raw.filter(n=>typeof n==='string'&&n.length<=120&&normalizeIngredient(n)).map(n=>[normalizeIngredient(n),n])).values()]:[];
 const work=names.slice(0,12);
 const dossiers=await Promise.all(work.map(n=>inspectIngredientKnowledge(db,redactContact(n),scope.ingredientDossiers)));
 const distinct=[...new Map(dossiers.filter(d=>d.identity).map(d=>[d.identity.id,d])).values()];
 const functions=new Map();
 for(const d of distinct)for(const fn of d.functions){if(!functions.has(fn))functions.set(fn,[]);functions.get(fn).push(d.identity.id);}
 const recorded=await checkCompatibility(db,distinct.map(d=>({id:d.identity.id})));
 const group=connectedRules(recorded.precautions);
 return {productId,revision:row.revision,coverage:{listed:names.length,resolved:dossiers.filter(d=>d.identity).length,
  unresolved:work.filter((_,i)=>!dossiers[i].identity).map(redactContact),truncated:names.length>work.length},
  functionalGroups:[...functions].slice(0,8).map(([name,ingredientIds])=>({name,ingredientIds})),
  interactionGroups:group.slice(0,8),reviewedPrecautionCount:recorded.precautions.length,
  productConcentration:null,productPH:null,compatibility:recorded.precautions.length?'requires_review':'not_established',
  suitability:scope.suitability?.products?.find(p=>p.productId===productId)?.status??'not_established',
  limitation:'Groups connect recorded pairwise precautions, not proof of a combined mechanism. Concentration, pH and final-formulation safety cannot be inferred from ingredient order or missing rules.'};
}
