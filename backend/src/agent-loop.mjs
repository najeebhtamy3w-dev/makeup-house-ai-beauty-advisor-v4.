import {redactContact} from './privacy.mjs';
import {generateRouter} from './openrouter.mjs';
import {semanticTools,executeSemanticTool} from './semantic-tools.mjs';
export async function runAgentLoop(env,request,{authorize,capMicro,perCallReserveMicro=Math.floor(capMicro/2),fetcher=fetch,maxCalls=2,scope={}}){
 if(typeof authorize!=='function'||!Number.isSafeInteger(capMicro)||capMicro<=0)throw new Error('Invalid agent authorization');
 if(!Number.isSafeInteger(perCallReserveMicro)||perCallReserveMicro<=0||perCallReserveMicro>capMicro)throw new Error('Invalid call reserve');
 if(!Number.isSafeInteger(maxCalls)||maxCalls<1||maxCalls>4)throw new Error('Invalid stage limit');
 let spent=0;
 async function invoke(extra){
  if(capMicro-spent<perCallReserveMicro)throw new Error('Insufficient remaining agent budget');
  if(!await authorize({spentMicro:spent,remainingMicro:capMicro-spent}))throw new Error('Agent authorization denied');
  const result=await generateRouter(env,{...request,...extra},fetcher);
  const cost=result.usage?.cost;
  if(typeof cost!=='number'||!Number.isFinite(cost)||cost<0)throw new Error('Unverified agent cost');
  spent+=Math.ceil(cost*1000000);
  if(Math.ceil(cost*1000000)>perCallReserveMicro||spent>capMicro)throw new Error('Agent budget exceeded');
  return result;
 }
 const ids=new Set(), signatures=new Set(), transcript=[];
 for(let stage=0;stage<maxCalls;stage++){
  const final=stage===maxCalls-1;
  const result=await invoke({tools:semanticTools,toolChoice:final?'none':'auto',toolMessages:transcript});
  if(!result.toolCalls)return {...result,actualMicro:spent};
  if(final)throw new Error('Agent stage limit');
  for(const call of result.toolCalls){
   if(typeof call.id!=='string'||!call.id||call.id.length>128||ids.has(call.id)||call.type!=='function')throw new Error('Invalid tool call');
   const signature=JSON.stringify([call.function?.name,JSON.parse(call.function?.arguments)]);
   if(signatures.has(signature))throw new Error('Repeated tool call');
   signatures.add(signature);ids.add(call.id);
  }
  const results=await Promise.all(result.toolCalls.map(async call=>({role:'tool',tool_call_id:call.id,content:JSON.stringify(await executeSemanticTool(env.DB,call,scope))})));
  for(const entry of results){if(entry.content.length>3500||redactContact(entry.content)!==entry.content)throw new Error('Unsafe tool result');}
  transcript.push({role:'assistant',content:null,tool_calls:result.toolCalls},...results);
 }
 throw new Error('Agent stage limit');
}
