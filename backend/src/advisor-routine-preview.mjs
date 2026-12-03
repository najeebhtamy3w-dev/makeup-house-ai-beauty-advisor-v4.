import {prepareRoutineContext,validateAIRoutineResult} from './ai-routines.mjs';
import {redactContact} from './privacy.mjs';
const periods=new Set(['morning','evening','hair','scalp','general']);
export function createAdvisorRoutinePreview(env,staff,customerId,products,evidenceIds){
 let prepared=null,started=false;
 const allowed=new Map(products.map(row=>[row.id,row.revision])),evidenceSet=new Set(evidenceIds);
 return {
  async prepare(args){
   if(started||staff.role!=='manager'||typeof customerId!=='string'||!args||Array.isArray(args)||
    Object.keys(args).length!==2||!periods.has(args.period)||!Array.isArray(args.productIds)||
    args.productIds.length<1||args.productIds.length>5||new Set(args.productIds).size!==args.productIds.length||
    !args.productIds.every(id=>allowed.has(id)))throw Error('Invalid routine review scope');
   started=true;
   const ctx=await prepareRoutineContext(env,staff,customerId,args);
   if(ctx.error||ctx.products.some(row=>row.revision!==allowed.get(row.id)))throw Error('Routine review context changed');
   ctx.evidence=ctx.evidence.filter(item=>evidenceSet.has(item.id));
   const ready=ctx.missing.length===0&&ctx.ingredients.compatibility.status!=='precautions_found'&&
    ctx.suitability.products.every(row=>row.status==='individual_suitability_unestablished');
   const payload={status:ready?'ready_for_draft_review':'needs_clarification',period:args.period,
    products:ctx.products.map(p=>({id:p.id,revision:p.revision})),reportedGoal:redactContact(ctx.profile?.goals??'').slice(0,300),
    missing:ctx.missing,ingredientCoverage:ctx.ingredients.coverageDetails,
    precaution:ctx.ingredients.compatibility.status==='precautions_found',
    suitability:ctx.suitability.products.map(({productId,status})=>({productId,status})),
    evidenceIds:ctx.evidence.map(item=>item.id),limitation:'Draft review only. Human review and separate explicit save are required. No claim of compatibility, efficacy or approval.'};
   prepared=ready?{ctx,period:args.period}:null;
   return payload;
  },
  resolve(raw){
   if(!prepared||raw?.kind!=='routine')return null;
   const result=validateAIRoutineResult(raw,prepared.ctx,prepared.period);
   return result?{status:'human_confirmation_required',scientificVerified:false,products:prepared.ctx.products.map(({id,name,revision})=>({id,name:redactContact(name),revision})),result}:null;
  }
 };
}
export function unfoldAdvisorDraft(text){
 if(typeof text!=='string'||text.length>12000)return {text,draft:undefined};
 let parsed;try{parsed=JSON.parse(text);}catch{return {text,draft:undefined};}
 if(!parsed||Array.isArray(parsed)||!Object.hasOwn(parsed,'routine'))return {text,draft:undefined};
 const {routine,...answer}=parsed;
 return {text:JSON.stringify(answer),draft:routine};
}
