import {ProviderDispatchBlocked} from './provider-dispatch.mjs';
import {linkedCorrection,recallRelevantTurns} from './conversation-recall.mjs';
import {isTopicReset} from './scientific.mjs';
import {redactContact} from './privacy.mjs';
import {rankVectors,fuseRanks} from './vector-retrieval.mjs';
// The injected embed function must enforce consent, redaction policy and cost settlement.
export async function hybridRecall(question,turns,{embed,recentCount=12,maxRecall=3}={}){
 const lexical=recallRelevantTurns(question,turns,{recentCount,maxRecall});
 if(typeof embed!=='function'||isTopicReset(question))return lexical;
 let start=0;
 for(let i=0;i<turns.length;i++)if(turns[i].role==='user'&&isTopicReset(turns[i].body))start=i;
 const end=Math.max(start,turns.length-recentCount);
 // Reserve candidates for lexical hits before filling the bounded batch with recent turns.
 // Otherwise enabling embeddings can remove an older hit before rank fusion sees it.
 const eligible=new Map();
 for(let i=end-1;i>=start;i--){
 const t=turns[i];if(t.role!=='user'||typeof t.body!=='string')continue;
 const body=redactContact(t.body).slice(0,500);
 if(body.trim()&&!eligible.has(body))eligible.set(body,{id:String(i),body});
 }
 const batchLimit=15;
 const chosen=new Map();
 for(const hit of lexical){
 if(chosen.size===batchLimit)break;
 const turn=eligible.get(hit.body);
 if(turn)chosen.set(turn.body,turn);
 }
 for(const [body,turn] of eligible){
 if(chosen.size===batchLimit)break;
 if(!chosen.has(body))chosen.set(body,turn);
 }
 const candidates=[...chosen.values()].sort((a,b)=>Number(b.id)-Number(a.id));
 if(!candidates.length)return lexical;
 let result;
 try{result=await embed([redactContact(question).slice(0,2000),...candidates.map(t=>t.body)]);}
 catch(error){
  if(error instanceof ProviderDispatchBlocked)return lexical;
  throw error; // Transport failure may already have incurred an unverified charge.
 }
 if(!result||!Array.isArray(result.vectors)||result.vectors.length!==candidates.length+1)throw Error('Invalid recall embeddings');
 const semantic=rankVectors(result.vectors[0],candidates.map((t,i)=>({id:t.id,model:result.model,vector:result.vectors[i+1]})),{model:result.model,limit:maxRecall});
 const lexicalIds=lexical.map(t=>chosen.get(t.body)?.id).filter(Boolean);
 const pin=maxRecall>0?chosen.get(linkedCorrection(question,turns,{recentCount})?.body)?.id:null;
 const rankings=[semantic.map(t=>t.id),lexicalIds].map(ranking=>pin?ranking.filter(id=>id!==pin):ranking);
 const slots=maxRecall-(pin?1:0),ids=slots>0?fuseRanks(rankings,slots):[];
 if(pin)ids.push(pin);
 return ids.sort((a,b)=>Number(a)-Number(b)).map(id=>({role:'user',body:candidates.find(c=>c.id===id).body}));
}
