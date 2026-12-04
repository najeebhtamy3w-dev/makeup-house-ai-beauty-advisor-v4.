import {researchEvidenceMapSafe} from './multisource-research.mjs';
import {knowledgeGraphResultSafe} from './knowledge-graph.mjs';
import {inventoryResultSafe} from './inventory.mjs';
import {redactContact} from './privacy.mjs';
import {generateRouter,fitsRouterToolTranscript} from './openrouter.mjs';
import {availableSemanticTools,executeSemanticTool,researchToolResultSafe} from './semantic-tools.mjs';
const omittedToolContent=JSON.stringify({status:'omitted_context_limit',limitation:'This tool result was omitted to fit the context budget. It supplies no evidence or conclusion.'});
function criticalResult(name,output){
 switch(name){
 case 'review_cosmetic_options':return output.formulation.reviewedPrecautionCount>0||output.evidence.status==='conflicting'||(output.research.records??[]).some(r=>r.status!=='unreviewed');
 case 'inspect_ingredient_knowledge':return Array.isArray(output.precautions)&&output.precautions.length>0;
 case 'inspect_selected_formulation':return output.reviewedPrecautionCount>0;
 case 'research_evidence_map':return output.records.some(row=>row.status!=='unreviewed');
 case 'read_reviewed_evidence_brief':return output.conflictingEvidenceIds.length>0;
 case 'prepare_routine_review':return output.status==='needs_clarification';
 case 'assess_selected_evidence':return output.conflictEvidenceIds.length>0;
 case 'check_ingredient_interactions':return output.status==='precautions_found';
 case 'get_selected_knowledge_graph':return output.edges.some(edge=>edge.relation==='recorded_precaution');
 case 'search_scientific_literature':return output.results.some(row=>row.reviewStatus==='quarantined');
 case 'retrieve_customer_memory':return output.memories.some(row=>row.key==='reported_sensitivities'||row.key==='reported_reactions');
 default:return false;
 }
}
function fitTranscript(messages,critical){
 if(fitsRouterToolTranscript(messages))return messages;
 // Preserve safety-bearing results before allocating space to recent optional
 // results. If they cannot fit together, do not synthesize without them.
 const packed=messages.map(message=>message.role==='tool'&&!critical.has(message.tool_call_id)?{...message,content:omittedToolContent}:message);
 if(!fitsRouterToolTranscript(packed))throw Error('Critical tool context exceeds safe bound');
 for(let i=messages.length-1;i>=0;i--){
  if(messages[i].role!=='tool'||critical.has(messages[i].tool_call_id))continue;
  const omitted=packed[i];
  packed[i]=messages[i];
  if(!fitsRouterToolTranscript(packed))packed[i]=omitted;
 }
 return packed;
}
function toolSignature(call){
 const {name,arguments:raw}=call.function;
 if(typeof raw!=='string'||raw.length>1000)throw Error('Invalid tool arguments');
 let args=JSON.parse(raw);
 if(['search_verified_products','search_general_knowledge','lookup_verified_ingredient'].includes(name)&&args&&
  typeof args==='object'&&!Array.isArray(args)&&Object.keys(args).length===1&&typeof args.query==='string'&&args.query.length<=100){
  args={query:args.query.trim()};
 }
 return JSON.stringify([name,args]);
}
export async function runAgentLoop(env,request,{authorize,capMicro,perCallReserveMicro=Math.floor(capMicro/2),fetcher=fetch,maxCalls=2,scope={}}){
 if(typeof authorize!=='function'||!Number.isSafeInteger(capMicro)||capMicro<=0)throw new Error('Invalid agent authorization');
 if(!Number.isSafeInteger(perCallReserveMicro)||perCallReserveMicro<=0||perCallReserveMicro>capMicro)throw new Error('Invalid call reserve');
 if(!Number.isSafeInteger(maxCalls)||maxCalls<1||maxCalls>4)throw new Error('Invalid stage limit');
 const priority=Array.isArray(scope.preferredTools)?scope.preferredTools:[];
 const rank=name=>priority.includes(name)?priority.indexOf(name):priority.length;
 const tools=availableSemanticTools(env,scope).sort((a,b)=>rank(a.function.name)-rank(b.function.name)),toolScope={...scope,fetcher,ingredientDossiers:new Map(),cosmeticResearchCache:new Map(),pubmedEnabled:env.RESEARCH_PUBMED_ENABLED==='true',researchEnabled:env.RESEARCH_ENABLED==='true',inventoryEnabled:env.AI_INVENTORY_TOOLS_ENABLED==='true',memoryEnabled:env.AI_CUSTOMER_MEMORY_ENABLED==='true'},availability=new Map(),optionBlockedEvidenceIds=new Set();
 let spent=0,interactionPrecaution=false;
 function requireCallReserve(){if(capMicro-spent<perCallReserveMicro)throw new Error('Insufficient remaining agent budget');}
 async function invoke(extra){
  requireCallReserve();
  if(!await authorize({spentMicro:spent,remainingMicro:capMicro-spent}))throw new Error('Agent authorization denied');
  const result=await generateRouter(env,{...request,...extra},fetcher);
  const cost=result.usage?.cost;
  if(typeof cost!=='number'||!Number.isFinite(cost)||cost<0)throw new Error('Unverified agent cost');
  spent+=Math.ceil(cost*1000000);
  if(Math.ceil(cost*1000000)>perCallReserveMicro||spent>capMicro)throw new Error('Agent budget exceeded');
  return result;
 }
 const ids=new Set(), signatures=new Set(), critical=new Set();let transcript=[];
 for(let stage=0;stage<maxCalls;stage++){
  const final=stage===maxCalls-1;
  const result=await invoke({tools,toolChoice:final?'none':'auto',toolMessages:transcript});
  if(!result.toolCalls)return {...result,actualMicro:spent,availability:[...availability.values()],interactionPrecaution,...(optionBlockedEvidenceIds.size?{optionBlockedEvidenceIds:[...optionBlockedEvidenceIds]}:{})};
  if(final)throw new Error('Agent stage limit');
  const signaturesById=new Map(),stageSignatures=new Set();
  for(const call of result.toolCalls){
   if(!tools.some(t=>t.function.name===call.function?.name))throw Error('Tool not authorized');
   if(typeof call.id!=='string'||!call.id||call.id.length>128||ids.has(call.id)||call.type!=='function')throw new Error('Invalid tool call');
   const signature=toolSignature(call);
   if(signatures.has(signature))throw new Error('Repeated tool call');
   signaturesById.set(call.id,signature);stageSignatures.add(signature);ids.add(call.id);
  }
  // Do not query data sources if budget cannot cover a response using them.
  requireCallReserve();
  const executions=new Map();
  const results=await Promise.all(result.toolCalls.map(async call=>{
   const signature=signaturesById.get(call.id);
   let execution=executions.get(signature);
   if(!execution){execution=(async()=>{
   if(!await authorize({spentMicro:spent,remainingMicro:capMicro-spent}))throw Error('Agent authorization denied');
   const output=await executeSemanticTool(env.DB,call,toolScope),content=JSON.stringify(output);
   if(content.length>3500)throw Error('Unsafe tool result');
   if(call.function.name==='check_local_availability'){
    if(!inventoryResultSafe(output))throw Error('Unsafe inventory result');
    availability.set(output.productId,output);
   }else if(call.function.name==='get_selected_knowledge_graph'){
    if(!knowledgeGraphResultSafe(output))throw Error('Unsafe knowledge graph result');
   }else if(call.function.name==='search_scientific_literature'){
    if(!researchToolResultSafe(output))throw Error('Unsafe research result');
   }else if(call.function.name==='research_evidence_map'){
    if(!researchEvidenceMapSafe(output))throw Error('Unsafe research map');
   }else if(call.function.name==='find_ingredient_identity_candidates'){
    if(!output.results.every(row=>Number.isSafeInteger(row.cid)&&row.sourceUrl==='https://pubchem.ncbi.nlm.nih.gov/compound/'+row.cid&&row.reviewStatus==='unreviewed'&&row.scope==='chemical_identity_only'))throw Error('Unsafe identity candidate result');
   }else if(redactContact(content)!==content)throw Error('Unsafe tool result');
   return {output,content};
   })();executions.set(signature,execution);}
   const {output,content}=await execution;
   if(call.function.name==='review_cosmetic_options')for(const id of output.evidence.conflictingIds)optionBlockedEvidenceIds.add(id);
   if(criticalResult(call.function.name,output)){
    critical.add(call.id);
    if((call.function.name==='review_cosmetic_options'&&output.formulation.reviewedPrecautionCount>0)||['check_ingredient_interactions','get_selected_knowledge_graph','inspect_selected_formulation'].includes(call.function.name))interactionPrecaution=true;
   }
   return {role:'tool',tool_call_id:call.id,content};
  }));
  for(const signature of stageSignatures)signatures.add(signature);
  // Replay only the validated request contract, not response-only metadata
  // (for example provider indexes). Keep IDs and raw arguments unchanged.
  const replayCalls=result.toolCalls.map(({id,type,function:{name,arguments:args}})=>({id,type,function:{name,arguments:args}}));
  transcript=fitTranscript([...transcript,{role:'assistant',content:null,tool_calls:replayCalls},...results],critical);
 }
 throw new Error('Agent stage limit');
}
