import {normalizeIngredient} from './ingredient-knowledge.mjs';
export function assessIndividualSuitability(products,profile){
 const fields=['skin_type','hair_type','goals','reported_sensitivities','current_products'];
 const known=fields.filter(k=>typeof profile?.[k]==='string'&&profile[k].trim());
 const sensitivities=typeof profile?.reported_sensitivities==='string'?profile.reported_sensitivities.split(/[,،;؛\n]/).map(normalizeIngredient).filter(Boolean):[];
 return {knownProfileFields:known,missingProfileFields:fields.filter(k=>!known.includes(k)),products:products.map(p=>{
 let names=null;try{const list=JSON.parse(p.ingredients_json);if(Array.isArray(list)&&list.length&&list.every(x=>typeof x==='string'&&normalizeIngredient(x)))names=list.map(normalizeIngredient);}catch{}
 const matches=names?names.filter(n=>sensitivities.includes(n)):[];
 return {productId:p.id,status:matches.length?'reported_sensitivity_match':!names?'ingredient_data_missing':'individual_suitability_unestablished',matchedIngredients:[...new Set(matches)]};
 }),instruction:'Treat exact reported sensitivity matches as precautions: do not recommend the matched product pending clarification. Ask about missing relevant profile fields. No match does not establish safety; free text, synonyms, concentration, formulation and individual tolerance require review. Do not infer efficacy from ingredient identity.'};
}

export function enforceIndividualSuitability(output,suitability){
 const blocked=suitability.products.filter(p=>p.status==='reported_sensitivity_match');
 if(!blocked.length)return output;
 // Replace all generated prose and claims, not merely matching product IDs:
 // unrestricted prose could otherwise recommend a flagged product indirectly.
 return {kind:'clarification',answer:'يوجد تطابق بين مكوّن مسجل في أحد المنتجات وحساسية مبلغ عنها. لا أوصي باستخدام المنتجات المحددة قبل توضيح الحساسية ومراجعة المكونات مع مختص. هل يمكنك تأكيد المكوّن الذي سبب التحسس؟',claims:[],limitations:['تم حجب التوصية احترازيًا بسبب تطابق الحساسية المبلغ عنها. عدم التطابق لا يثبت السلامة.']};
}
