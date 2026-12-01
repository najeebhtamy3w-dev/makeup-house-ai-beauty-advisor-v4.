import {retrieveIngredientKnowledge} from './ingredient-knowledge.mjs';
import {checkCompatibility} from './ingredient-compatibility.mjs';
export async function ingredientContext(db,products){
 const names=[];
 for(const p of products){try{const list=JSON.parse(p.ingredients_json);if(Array.isArray(list))for(const x of list)if(typeof x==='string'&&x.length<=120)names.push(x);}catch{}}
 const records=await retrieveIngredientKnowledge(db,names);
 return {records,compatibility:await checkCompatibility(db,records),coverage:'verified_exact_names_only'};
}
