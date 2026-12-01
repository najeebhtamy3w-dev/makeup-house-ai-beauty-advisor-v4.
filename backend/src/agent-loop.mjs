import {generateRouter} from './openrouter.mjs';
import {semanticTools,executeSemanticTool} from './semantic-tools.mjs';
export async function runAgentLoop(env,request,{authorize,capMicro,perCallReserveMicro=Math.floor(capMicro/2),fetcher=fetch}){
 if(typeof authorize!=='function'||!Number.isSafeInteger(capMicro)||capMicro<=0)throw new Error('Invalid agent authorization');
 if(!Number.isSafeInteger(perCallReserveMicro)||perCallReserveMicro<=0||perCallReserveMicro>capMicro)throw new Error('Invalid call reserve');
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
 const first=await invoke({tools:semanticTools});
 if(!first.toolCalls)return {...first,actualMicro:spent};
 const ids=new Set();
 for(const call of first.toolCalls){
  if(typeof call.id!=='string'||!call.id||call.id.length>128||ids.has(call.id)||call.type!=='function')throw new Error('Invalid tool call');
  ids.add(call.id);
 }
 const results=await Promise.all(first.toolCalls.map(async call=>({role:'tool',tool_call_id:call.id,content:JSON.stringify(await executeSemanticTool(env.DB,call))})));
 const second=await invoke({tools:semanticTools,toolChoice:'none',toolMessages:[{role:'assistant',content:null,tool_calls:first.toolCalls},...results]});
 return {...second,actualMicro:spent};
}
