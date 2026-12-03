import {redactContact} from './privacy.mjs';
const core=['goals','reported_sensitivities','reported_reactions','current_products'];
const domains={skin:['skin_type',...core],hair:['hair_type',...core],scalp:['scalp_characteristics','hair_type',...core]};
export function assessCosmeticContext(args,profile,memory){
 if(!args||Array.isArray(args)||Object.keys(args).length!==1||!Object.hasOwn(domains,args.domain))throw Error('Invalid cosmetic assessment domain');
 const fields=domains[args.domain],facts={},missing=[],conflicts=[];
 const clean=value=>typeof value==='string'?redactContact(value).trim().slice(0,120):'';
 for(const field of fields){
  const recorded=clean(profile?.[field]),owned=memory.find(entry=>entry.key===field),remembered=clean(owned?.value);
  if(!recorded){missing.push(field);if(remembered)facts[field]={memoryHint:remembered,memoryRevision:owned.revision};continue;}
  facts[field]={reported:recorded};
  if(remembered&&recorded.normalize('NFKC')!==remembered.normalize('NFKC')){
   conflicts.push(field);facts[field].memoryHint=remembered;facts[field].memoryRevision=owned.revision;
  }
 }
 return {domain:args.domain,facts,missing,conflicts,clinicalConclusion:null,
  limitation:'Use user-reported facts to ask targeted clarifying questions; conflicts and missing fields are not negative findings or clinical conclusions.'};
}
