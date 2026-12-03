import {normalizeArabicForRouting,isTopicReset} from './scientific.mjs';
const correction=/^(?:لا[،,\s]+(?:قصدي|اقصد)|تصحيح(?:[،:\s]|$))/u;
export const isExplicitCorrection=value=>typeof value==='string'&&correction.test(normalizeArabicForRouting(value).trim());
const rejection=/^(?:(?:لا)[،,\s]+)?(?:مش|مو|ليس)\s+(?:هذا|هاذا|ذا|هذي|هذه|ذي)\s+(?:المنتج|الصنف)(?=$|[،,.!؟\s])/u;
const cues={
 safety:/حساسي|تهيج|تحسس|تورم|حرق|حامل|رضاع|allerg|swelling/iu,
 skin:/بشر|الخد|الجبه|الجبهة|جفاف|دهني|ناشف|ترطيب|skin/iu,
 hair:/شعر|تساقط|hair/iu,scalp:/فروة|قشرة|scalp/iu,
 ingredients:/مكون|inci|ingredient/iu,formulation:/تركيب|تفاعل|formulat|interact/iu,
 product:/منتج|صنف|صورته|product/iu,comparison:/قارن|مقارن|فرق|compare/iu,
 routine:/روتين|ترتيب الاستخدام|routine/iu,research:/دراس|ابحاث|مراجعة علمية|study|research/iu,
 evidence:/دليل|ادلة|مصدر|evidence/iu,inventory:/مخزون|متوفر|توفر|stock/iu,
 vision:/صورة|صورته|image/iu,memory:/تذكر|قلت لك|memory/iu
};
const priorities={
 skin:['assess_cosmetic_context','review_cosmetic_options','lookup_verified_ingredient','search_general_knowledge'],hair:['assess_cosmetic_context','review_cosmetic_options','lookup_verified_ingredient','search_general_knowledge'],
 scalp:['assess_cosmetic_context','review_cosmetic_options','lookup_verified_ingredient','search_general_knowledge'],ingredients:['inspect_ingredient_knowledge','lookup_verified_ingredient','read_confirmed_product'],
 formulation:['inspect_selected_formulation','check_ingredient_interactions','get_selected_knowledge_graph'],product:['read_confirmed_product','search_verified_products'],
 comparison:['assess_selected_evidence','compare_selected_products','review_selected_product_evidence'],routine:['prepare_routine_review','check_ingredient_interactions','read_confirmed_product'],
 safety:['check_ingredient_interactions','read_confirmed_product'],research:['research_evidence_map','search_scientific_literature','review_selected_product_evidence'],
 evidence:['read_reviewed_evidence_brief','review_selected_product_evidence','get_selected_knowledge_graph'],inventory:['check_local_availability'],
 vision:['read_confirmed_product','search_verified_products'],memory:['retrieve_customer_memory']
};
function answerText(body){
 try{const parsed=JSON.parse(body);return typeof parsed?.answer==='string'?parsed.answer:'';}catch{return body;}
}
// Anchors point into already-authorized recent history. They are hints for
// model routing, never new clinical facts, product IDs or permissions.
export function dialogueFocus(question,history){
 const q=normalizeArabicForRouting(question).trim(),last=history.length-1;
 const priorUser=history.findLastIndex(turn=>turn.role==='user');
 const latestCorrectionTurn=isExplicitCorrection(question)?'current':priorUser>=0&&isExplicitCorrection(history[priorUser].body)?priorUser:null;
 const lastAnswer=last>=0&&history[last].role==='assistant'?answerText(history[last].body):'';
 const marks=lastAnswer.match(/[؟?]/gu)?.length??0;
 const short=q.split(/\s+/u).length<=6&&q.length<=100;
 const followUp=short&&marks>0&&priorUser>=0&&!isTopicReset(question)
  ?{assistantQuestionTurn:last,precedingUserTurn:priorUser,ambiguous:marks>1}:null;
 const direct=Object.keys(cues).filter(name=>cues[name].test(q));
 const priorContext=short&&priorUser>=0&&!direct.length?normalizeArabicForRouting(history[priorUser].body):'';
 const specialties=direct.length?direct:Object.keys(cues).filter(name=>cues[name].test(priorContext));
 return {latestCorrectionTurn,followUp,specialties,preferredTools:[...new Set(specialties.flatMap(name=>priorities[name]??[]))]};
}
export function requiresProductReselection(question,inherited,explicit){
 if(!rejection.test(normalizeArabicForRouting(question).trim()))return false;
 return !Array.isArray(explicit)||!explicit.length||explicit.some(id=>inherited.includes(id));
}

// Only explicit references trigger this flow. The object ID always comes from
// the authenticated request, never from a guessed image in conversation text.
export function refersToPastPhoto(question){
 return /(?:صورته (?:قبل|سابقا)|الصورة السابقة|الصوره السابقه|الصورة اللي صورتها قبل)/u.test(normalizeArabicForRouting(question));
}
