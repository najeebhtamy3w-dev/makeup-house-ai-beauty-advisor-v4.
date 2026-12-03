import {normalizeIngredient} from './ingredient-knowledge.mjs';
import {redactContact} from './privacy.mjs';

const scopes=new Set(['ingredient_study','formulation_study','regulatory_statement','manufacturer_statement']);
const functions=new Set(['humectant','emollient','occlusive','surfactant','preservative','antioxidant','emulsifier','skin_conditioning','hair_conditioning','solvent','chelating','ph_adjuster','uv_filter','viscosity_control']);
const safeText=(value,max)=>typeof value==='string'&&value.trim()&&value.length<=max&&!/[\u0000-\u001f]/u.test(value)&&redactContact(value)===value;
export function publicHttps(value){
 try{if(typeof value!=='string'||value.length>500)return null;const url=new URL(value);return url.protocol==='https:'&&!url.username&&!url.password?url.href:null;}catch{return null;}
}
const decode=row=>{
 if(!row||!safeText(row.inci_name,120)||!publicHttps(row.source_url))return null;
 try{const facts=JSON.parse(row.facts_json);return facts&&typeof facts==='object'&&!Array.isArray(facts)?{...row,facts}:null;}catch{return null;}
};
const draftLimitation='Reviewed catalog knowledge, not independent verification. A cited study concentration is not the concentration of a finished product.';
function project(row,match,alias){
 const facts=row.facts;
 const packaged=facts.curatedPack?.id==='mh-cosmetic-curated'&&typeof facts.curatedPack.version==='string'&&/^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(facts.curatedPack.version);
 const provenance=packaged?{packId:facts.curatedPack.id,version:facts.curatedPack.version,identityScope:'chemical_identity_not_regulatory_approval',
  functionSources:(Array.isArray(facts.functionSources)?facts.functionSources:[]).slice(0,4)
   .filter(v=>v&&functions.has(v.name)&&typeof v.url==='string'&&v.url.length<=180&&publicHttps(v.url))
   .slice(0,2).map(v=>({function:v.name,sourceUrl:publicHttps(v.url)}))}:null;
 const claims=key=>(Array.isArray(facts[key])?facts[key]:[]).slice(0,8)
  .filter(v=>v&&safeText(v.text,220)&&publicHttps(v.sourceUrl)).slice(0,2)
  .map(v=>({text:v.text,sourceUrl:publicHttps(v.sourceUrl)}));
 const findings=(Array.isArray(facts.reviewedFindings)?facts.reviewedFindings:[]).slice(0,10)
  .filter(v=>v&&safeText(v.statement,240)&&scopes.has(v.scope)&&publicHttps(v.sourceUrl)&&
   (v.concentrationPercent==null||typeof v.concentrationPercent==='number'&&Number.isFinite(v.concentrationPercent)&&v.concentrationPercent>=0&&v.concentrationPercent<=100))
  .slice(0,3).map(v=>({statement:v.statement,scope:v.scope,sourceUrl:publicHttps(v.sourceUrl),concentrationPercent:v.concentrationPercent??null}));
 return {status:'reviewed_record',identity:{id:row.id,inci:row.inci_name,source:publicHttps(row.source_url),match,...(alias?{alias:alias.name,aliasSource:publicHttps(alias.sourceUrl)}:{})},
  ...(provenance?{provenance}:{}),classification:safeText(facts.classification,100)?facts.classification:null,
  functions:[...new Set(Array.isArray(facts.cosmeticFunctions)?facts.cosmeticFunctions.filter(v=>functions.has(v)):[])].slice(0,6),
  mechanisms:claims('mechanisms'),findings,precautions:claims('precautions'),productConcentration:null,limitation:draftLimitation};
}

async function resolve(db,name){
 const canonical=decode(await db.prepare("SELECT id,inci_name,source_url,facts_json FROM ingredient_knowledge WHERE normalized_name=? AND review_status='verified'").bind(name).first());
 if(canonical)return project(canonical,'canonical',null);
 // Do not expand aliases from spelling distance or model output. The
 // reviewer must publish an exact normalized alias and its source together.
 const matches=await db.prepare(`SELECT id,inci_name,source_url,facts_json FROM ingredient_knowledge
 WHERE review_status='verified' AND EXISTS (
 SELECT 1 FROM json_each(CASE WHEN json_valid(facts_json) THEN facts_json ELSE '{}' END,'$.verifiedAliases') a
 WHERE CASE WHEN a.type='object' THEN json_extract(a.value,'$.normalized') END=?) ORDER BY id LIMIT 13`).bind(name).all();
 if(matches.results.length>=13)return {status:'ambiguous_alias',identity:null,limitation:'No identity inferred from a non-unique alias.'};
 const valid=[];
 for(const row of matches.results){
  const record=decode(row);
  const verified=Array.isArray(record?.facts.verifiedAliases)?record.facts.verifiedAliases.slice(0,40):[];
  const alias=verified.find(v=>v&&v.normalized===name&&safeText(v.name,120)&&normalizeIngredient(v.name)===name&&publicHttps(v.sourceUrl));
  if(alias)valid.push({record,alias});
 }
 if(valid.length!==1)return {status:valid.length?'ambiguous_alias':'not_found',identity:null,limitation:'No unique reviewed identity. Do not substitute a similarly named ingredient.'};
 return project(valid[0].record,'verified_alias',valid[0].alias);
}

export async function inspectIngredientKnowledge(db,name,cache){
 if(!safeText(name,120))throw Error('Invalid ingredient identity request');
 const key=normalizeIngredient(name);
 if(!key)throw Error('Invalid ingredient identity request');
 if(!cache)return resolve(db,key);
 if(!cache.has(key))cache.set(key,resolve(db,key));
 return cache.get(key);
}
