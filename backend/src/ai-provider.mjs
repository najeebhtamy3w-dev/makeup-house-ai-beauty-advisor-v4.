import {generate} from './openai.mjs';
import {generateRouter} from './openrouter.mjs';
export async function generateAI(env,request,fetcher=fetch){
 switch(env.AI_PROVIDER){
 case 'openai':return generate(env,request,fetcher);
 case 'openrouter':return generateRouter(env,request,fetcher);
 default:throw new Error('AI provider not configured');
 }
}
