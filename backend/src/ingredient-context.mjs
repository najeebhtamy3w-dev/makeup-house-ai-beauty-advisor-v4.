import {retrieveIngredientKnowledge,normalizeIngredient} from './ingredient-knowledge.mjs';
import {checkCompatibility} from './ingredient-compatibility.mjs';
export async function ingredientContext(db,products){
 const names=[];
 let incompleteLists=0;
 for(const p of products){
 try{
 const list=JSON.parse(p.ingredients_json);
 if(!Array.isArray(list)||!list.length){incompleteLists++;continue;}
 let incomplete=false;
 for(const x of list){if(typeof x==='string'&&x.length<=120&&normalizeIngredient(x))names.push(x);else incomplete=true;}
 if(incomplete)incompleteLists++;
 }catch{incompleteLists++;}
 }
 const records=await retrieveIngredientKnowledge(db,names);
 const requested=[...new Set(names.map(normalizeIngredient))];
 const matched=new Set(records.map(r=>normalizeIngredient(r.name)));
 return {records,compatibility:await checkCompatibility(db,records),coverage:'verified_exact_names_only',coverageDetails:{requested:requested.length,matched:requested.filter(n=>matched.has(n)).length,incompleteLists,lookupLimit:50}};
}
