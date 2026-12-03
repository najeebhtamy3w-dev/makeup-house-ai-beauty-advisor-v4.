import {knowledgeGraphResultSafe} from './knowledge-graph.mjs';
import {inventoryResultSafe} from './inventory.mjs';
import {redactContact} from './privacy.mjs';
import {generateRouter,fitsRouterToolTranscript} from './openrouter.mjs';
import {availableSemanticTools,executeSemanticTool,researchToolResultSafe} from './semantic-tools.mjs';
const omittedToolContent=JSON.stringify({status:'omitted_context_limit',limitation:'This tool result was omitted to fit the context budget. It supplies no evidence or conclusion.'});
function fitTranscript(messages){
 if(fitsRouterToolTranscript(messages))return messages;
 // Never slice JSON results or drop the assistant/tool pairing. Keep the
 // newest complete results that fit, with explicit markers for the others.
 const packed=messages.map(message=>message.role==='tool'?{...message,content:omittedToolContent}:message);
 if(!fitsRouterToolTranscript(packed))throw Error('Invalid tool transcript');
 for(let i=messages.length-1;i>=0;i--){
  if(messages[i].role!=='tool')continue;
  const omitted=packed[i];
  packed[i]=messages[i];
  if(!fitsRouterToolTranscript(packed))packed[i]=omitted;
 }
 return packed;
}
export async function runAgentLoop(env,request,{authorize,capMicro,perCallReserveMicro=Math.floor(capMicro/2),fetcher=fetch,maxCalls=2,scope={}}){
 if(typeof authorize!=='function'||!Number.isSafeInteger(capMicro)||capMicro<=0)throw new Error('Invalid agent authorization');
 if(!Number.isSafeInteger(perCallReserveMicro)||perCallReserveMicro<=0||perCallReserveMicro>capMicro)throw new Error('Invalid call reserve');
 if(!Number.isSafeInteger(maxCalls)||maxCalls<1||maxCalls>4)throw new Error('Invalid stage limit');
 const tools=availableSemanticTools(env,scope),toolScope={...scope,fetcher,researchEnabled:env.RESEARCH_ENABLED==='true',inventoryEnabled:env.AI_INVENTORY_TOOLS_ENABLED==='true',memoryEnabled:env.AI_CUSTOMER_MEMORY_ENABLED==='true'},availability=new Map();
 let spent=0;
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
 const ids=new Set(), signatures=new Set();let transcript=[];
 for(let stage=0;stage<maxCalls;stage++){
  const final=stage===maxCalls-1;
  const result=await invoke({tools,toolChoice:final?'none':'auto',toolMessages:transcript});
  if(!result.toolCalls)return {...result,actualMicro:spent,availability:[...availability.values()]};
  if(final)throw new Error('Agent stage limit');
  for(const call of result.toolCalls){
   if(!tools.some(t=>t.function.name===call.function?.name))throw Error('Tool not authorized');
   if(typeof call.id!=='string'||!call.id||call.id.length>128||ids.has(call.id)||call.type!=='function')throw new Error('Invalid tool call');
   const signature=JSON.stringify([call.function?.name,JSON.parse(call.function?.arguments)]);
   if(signatures.has(signature))throw new Error('Repeated tool call');
   signatures.add(signature);ids.add(call.id);
  }
  // Do not query data sources if budget cannot cover a response using them.
  requireCallReserve();
  const results=await Promise.all(result.toolCalls.map(async call=>{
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
   }else if(redactContact(content)!==content)throw Error('Unsafe tool result');
   return {role:'tool',tool_call_id:call.id,content};
  }));
  transcript=fitTranscript([...transcript,{role:'assistant',content:null,tool_calls:result.toolCalls},...results]);
 }
 throw new Error('Agent stage limit');
}
