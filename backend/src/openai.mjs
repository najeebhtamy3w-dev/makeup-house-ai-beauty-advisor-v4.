// Transport only. Caller must authenticate, authorize, reserve budget and validate output.
export async function generate(env,{instructions,input,maxOutputTokens},fetcher=fetch) {
 if(!env.OPENAI_API_KEY||!env.OPENAI_MODEL) throw new Error('AI not configured');
 if(!Number.isInteger(maxOutputTokens)||maxOutputTokens<1||maxOutputTokens>2048) throw new Error('Invalid output limit');
 const response=await fetcher('https://api.openai.com/v1/responses',{method:'POST',headers:{Authorization:'Bearer '+env.OPENAI_API_KEY,'Content-Type':'application/json'},body:JSON.stringify({model:env.OPENAI_MODEL,instructions,input,max_output_tokens:maxOutputTokens,store:false}),signal:AbortSignal.timeout(45000)});
 if(!response.ok) throw new Error('AI upstream failure '+response.status);
 const data=await response.json();
 if(data.status!=='completed') throw new Error('Incomplete AI response');
 const text=(data.output??[]).flatMap(x=>x.content??[]).filter(x=>x.type==='output_text').map(x=>x.text).join('\n');
 if(!text.trim()) throw new Error('Empty AI response');
 return {text,usage:data.usage};
}
