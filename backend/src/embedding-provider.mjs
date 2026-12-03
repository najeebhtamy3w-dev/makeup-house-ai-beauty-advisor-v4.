// Explicit opt-in; caller must authorize and reserve the cost before invoking.
export async function embedTexts(env,texts,{authorize,reserve,fetcher=fetch,onUsage}={}){
 if(env.AI_EMBEDDINGS_ENABLED!=='true'||!env.OPENROUTER_API_KEY||!env.OPENROUTER_EMBEDDING_MODEL)throw Error('Embeddings disabled');
 if(!Array.isArray(texts)||!texts.length||texts.length>16||texts.some(t=>typeof t!=='string'||!t.trim()||t.length>2000))throw Error('Invalid embedding input');
 if(typeof authorize!=='function'||typeof reserve!=='function'||await authorize()!==true||await reserve()!==true||await authorize()!==true)throw Error('Embedding authorization denied');
 const response=await fetcher('https://openrouter.ai/api/v1/embeddings',{method:'POST',headers:{Authorization:'Bearer '+env.OPENROUTER_API_KEY,'Content-Type':'application/json'},body:JSON.stringify({model:env.OPENROUTER_EMBEDDING_MODEL,input:texts,provider:{data_collection:'deny',allow_fallbacks:false}}),signal:AbortSignal.timeout(20000)});
 if(!response.ok)throw Error('Embedding provider unavailable');
 const reader=response.body?.getReader();if(!reader)throw Error('Invalid embedding response');
 let size=0,raw='';const decoder=new TextDecoder();
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>2097152){await reader.cancel();throw Error('Embedding response too large');}raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}finally{reader.releaseLock();}
 const data=JSON.parse(raw);
 if(!data?.error)onUsage?.(data?.usage);
 if(data.model!==env.OPENROUTER_EMBEDDING_MODEL||!Array.isArray(data.data)||data.data.length!==texts.length)throw Error('Embedding model or count mismatch');
 const vectors=Array(texts.length);let dimension;
 for(const item of data.data){const v=item.embedding,i=item.index;if(!Number.isInteger(i)||i<0||i>=texts.length||vectors[i]||!Array.isArray(v)||!v.length||v.length>4096||v.some(x=>!Number.isFinite(x))||!v.some(x=>x!==0)|| (dimension!==undefined&&v.length!==dimension))throw Error('Invalid embedding vector');dimension=v.length;vectors[i]=v;}
 return {model:data.model,vectors,usage:data.usage};
}
