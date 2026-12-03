import {normalizeIngredient} from './ingredient-knowledge.mjs';
import {redactContact} from './privacy.mjs';

const sourceRules={
 pubchem_identity:/^https:\/\/pubchem\.ncbi\.nlm\.nih\.gov\/compound\/[1-9][0-9]{0,11}\/?$/,
 pubmed_study:/^https:\/\/pubmed\.ncbi\.nlm\.nih\.gov\/[1-9][0-9]{0,11}\/$/,
 sccs_opinion:/^https:\/\/health\.ec\.europa\.eu\/publications\/[a-z0-9-]{8,180}_en$/
};
const knownFunctions=new Set(['humectant','emollient','skin_conditioning','hair_conditioning','surfactant']);
const clean=(x,max)=>typeof x==='string'&&x.trim()===x&&x.length>0&&x.length<=max&&!/[\u0000-\u001f]/u.test(x)&&redactContact(x)===x;
function source(x,allowed){
 if(!x||!allowed.includes(x.kind)||typeof x.url!=='string'||!sourceRules[x.kind].test(x.url))throw Error('Invalid knowledge source');
 return {kind:x.kind,url:x.url};
}
function validatePack(pack){
 if(!pack||pack.schema!==1||pack.id!=='mh-cosmetic-curated'||typeof pack.version!=='string'||!/^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(pack.version)||
  !Array.isArray(pack.ingredients)||!pack.ingredients.length||pack.ingredients.length>40)throw Error('Invalid knowledge pack manifest');
 const ids=new Set(),names=new Set(),cids=new Set(),aliases=new Set();
 const rows=pack.ingredients.map(r=>{
  if(!r||typeof r.key!=='string'||!/^[a-z][a-z0-9-]{1,35}$/.test(r.key)||
   !clean(r.name,100)||! /^[A-Za-z0-9][A-Za-z0-9 -]*$/.test(r.name)||
   !Array.isArray(r.arabicLabels)||r.arabicLabels.length>4||!r.arabicLabels.every(n=>clean(n,90)&&/^[\p{Script=Arabic}\p{M} \-]+$/u.test(n))||
   !Array.isArray(r.englishAliases)||r.englishAliases.length>4||!r.englishAliases.every(n=>clean(n,100)&&/^[A-Za-z0-9][A-Za-z0-9 -]*$/.test(n))||
   !Array.isArray(r.functions)||r.functions.length>4||!Array.isArray(r.findings)||r.findings.length>3)throw Error('Invalid ingredient row');
  const name=normalizeIngredient(r.name),identity=source(r.identitySource,['pubchem_identity']),cid=identity.url.split('/').filter(Boolean).at(-1);
  if(ids.has(r.key)||names.has(name)||cids.has(cid))throw Error('Duplicate ingredient');
  ids.add(r.key);names.add(name);cids.add(cid);
  const allAliases=[...r.arabicLabels,...r.englishAliases].map(alias=>{
   const key=normalizeIngredient(alias);
   if(aliases.has(key))throw Error('Duplicate ingredient alias');
   aliases.add(key);
   return {name:alias,normalized:key,sourceUrl:identity.url,terminologyOrigin:r.arabicLabels.includes(alias)?'editorial_arabic_label':'source_alias'};
  });
  const functions=r.functions.map(x=>{
   if(!knownFunctions.has(x?.name))throw Error('Invalid cosmetic function');
   return {name:x.name,...source(x.source,['pubmed_study','sccs_opinion'])};
  });
  const findings=r.findings.map(x=>{
   const cited=source(x?.source,['pubmed_study','sccs_opinion']);
   if(!clean(x.statement,225)||!['formulation_study','ingredient_study','regulatory_statement'].includes(x.scope)||
    (x.scope==='regulatory_statement')!==(cited.kind==='sccs_opinion'))throw Error('Invalid scoped finding');
   return {statement:x.statement,scope:x.scope,sourceUrl:cited.url};
  });
  const facts={curatedPack:{id:pack.id,version:pack.version,identityBasis:'chemical_identity_mapping_review_required',arabicProvenance:'editorial_transliteration_review_required'},
   cid:Number(cid),identitySource:identity,verifiedAliases:allAliases,cosmeticFunctions:[...new Set(functions.map(x=>x.name))],functionSources:functions,reviewedFindings:findings};
  return {id:'pack-'+r.key,name:r.name,normalized:name,source:identity.url,facts:JSON.stringify(facts)};
 });
 if([...names].some(x=>aliases.has(x)))throw Error('Alias conflicts with a canonical name');
 return rows;
}

// Local staging only. Existing records (including rejected ones) are never
// overwritten. Version changes become a reviewer comparison, not approval.
export async function stageKnowledgePack(db,pack){
 const rows=validatePack(pack);
 const batch=await db.batch(rows.map(r=>db.prepare("INSERT INTO ingredient_knowledge(id,inci_name,normalized_name,source_url,facts_json,review_status) VALUES(?,?,?,?,?,'draft') ON CONFLICT DO NOTHING").bind(r.id,r.name,r.normalized,r.source,r.facts))
  .concat(rows.map(r=>db.prepare('SELECT id,inci_name,source_url,facts_json,review_status FROM ingredient_knowledge WHERE normalized_name=?').bind(r.normalized))));
 // Direct-change semantics are normalized by the project's D1/SQLite adapter.
 // Read the resulting rows in the same batch to classify old versus new content.
 // No change is made to any existing record.
 const inserted=batch.slice(0,rows.length),existing=batch.slice(rows.length).map(x=>x.results?.[0]);
 const staged=[],unchanged=[],needsManualComparison=[];
 for(let i=0;i<rows.length;i++){
  const r=rows[i],old=existing[i];
  const entry={id:old?.id??r.id,name:r.name,status:old?.review_status??'not_staged'};
  if(old?.id===r.id&&old.source_url===r.source&&old.facts_json===r.facts)(inserted[i].meta.changes===1?staged:unchanged).push(entry);
  else needsManualComparison.push(entry);
 }
 return {packId:pack.id,version:pack.version,staged,unchanged,needsManualComparison};
}
