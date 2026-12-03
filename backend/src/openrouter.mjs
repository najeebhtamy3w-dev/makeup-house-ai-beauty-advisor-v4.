// Shared transcript bounds for the model adapter and the orchestration layer.
export function fitsRouterToolTranscript(messages){
 return Array.isArray(messages)&&messages.length<=12&&JSON.stringify(messages).length<=12000;
}
// Server-only transport; never expose this function directly to clients.
export async function generateRouter(env,{instructions,input,maxOutputTokens,tools,toolChoice='auto',toolMessages=[],imageInputs=[],onUsage},fetcher=fetch){
 if(!env.OPENROUTER_API_KEY||!env.OPENROUTER_MODEL)throw new Error('Router not configured');
 if(!Number.isInteger(maxOutputTokens)||maxOutputTokens<1||maxOutputTokens>2048)throw new Error('Invalid output limit');
 if(typeof instructions!=='string'||typeof input!=='string'||input.length>24000)throw new Error('Invalid input');
 if(!Array.isArray(imageInputs)||imageInputs.length>3||imageInputs.some(image=>typeof image!=='string'||image.length>2800000||!/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(image))||imageInputs.reduce((sum,image)=>sum+image.length,0)>5600000)throw new Error('Invalid image input');
 const userContent=imageInputs.length?[{type:'text',text:input},...imageInputs.map(url=>({type:'image_url',image_url:{url,detail:'low'}}))]:input;
 if(!fitsRouterToolTranscript(toolMessages))throw new Error('Invalid tool transcript');
 const response=await fetcher('https://openrouter.ai/api/v1/chat/completions',{method:'POST',redirect:'error',headers:{Authorization:'Bearer '+env.OPENROUTER_API_KEY,'Content-Type':'application/json'},body:JSON.stringify({model:env.OPENROUTER_MODEL,messages:[{role:'system',content:instructions},{role:'user',content:userContent},...toolMessages],max_tokens:maxOutputTokens,...(tools?.length?{tools,tool_choice:toolChoice}:{}),provider:{data_collection:'deny',allow_fallbacks:false}}),signal:AbortSignal.timeout(45000)});
 if(!response.ok)throw new Error('Router upstream failure '+response.status);
 const data=await response.json();
 if(!data?.error)onUsage?.(data?.usage);
 const choice=data.choices?.[0];
 if(toolChoice!=='none'&&tools?.length&&choice?.finish_reason==='tool_calls'&&Array.isArray(choice.message?.tool_calls)&&choice.message.tool_calls.length>0&&choice.message.tool_calls.length<=3)return {toolCalls:choice.message.tool_calls,usage:data.usage,model:data.model};
 if(choice?.finish_reason!=='stop'||typeof choice.message?.content!=='string'||!choice.message.content.trim())throw new Error('Incomplete router response');
 return {text:choice.message.content,usage:data.usage,model:data.model};
}
