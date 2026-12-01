import {recallRelevantTurns} from './conversation-recall.mjs';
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
 const candidates=[];const seen=new Set();
 for(let i=end-1;i>=start&&candidates.length<15;i--){
 const t=turns[i];if(t.role!=='user'||typeof t.body!=='string')continue;
 const body=redactContact(t.body).slice(0,500);
 if(!body.trim()||seen.has(body))continue;seen.add(body);candidates.push({id:String(i),body});
 }
 if(!candidates.length)return lexical;
 const result=await embed([redactContact(question).slice(0,2000),...candidates.map(t=>t.body)]);
 if(!result||!Array.isArray(result.vectors)||result.vectors.length!==candidates.length+1)throw Error('Invalid recall embeddings');
 const semantic=rankVectors(result.vectors[0],candidates.map((t,i)=>({id:t.id,model:result.model,vector:result.vectors[i+1]})),{model:result.model,limit:maxRecall});
 const lexicalIds=lexical.map(t=>candidates.find(c=>c.body===t.body)?.id).filter(Boolean);
 const ids=fuseRanks([semantic.map(t=>t.id),lexicalIds],maxRecall);
 return ids.sort((a,b)=>Number(a)-Number(b)).map(id=>({role:'user',body:candidates.find(c=>c.id===id).body}));
}
