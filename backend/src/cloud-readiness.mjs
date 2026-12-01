export function cloudReadiness(env){
 const checks={provider:env.AI_PROVIDER==='openrouter',secret:typeof env.OPENROUTER_API_KEY==='string'&&!!env.OPENROUTER_API_KEY,model:typeof env.OPENROUTER_MODEL==='string'&&!!env.OPENROUTER_MODEL,budget:Number.isSafeInteger(Number(env.AI_REQUEST_RESERVE_MICRO))&&Number(env.AI_REQUEST_RESERVE_MICRO)>0&&Number(env.AI_REQUEST_RESERVE_MICRO)<=5000000,enabled:env.AI_ENABLED==='true'};
 return {checks,configured:Object.values(checks).every(Boolean),liveVerified:false};
}
