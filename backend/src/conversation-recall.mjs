import {normalizeArabicForRouting,isTopicReset} from './scientific.mjs';
import {redactContact} from './privacy.mjs';
const tokens=s=>new Set(normalizeArabicForRouting(s).toLowerCase().match(/[\p{L}\p{N}]{3,}/gu)||[]);
export function recallRelevantTurns(question,chronological,{recentCount=12,maxRecall=3}={}){
 if(isTopicReset(question))return [];
 let start=0;
 for(let i=0;i<chronological.length;i++)if(chronological[i].role==='user'&&isTopicReset(chronological[i].body))start=i;
 const recentStart=Math.max(start,chronological.length-recentCount);
 const query=tokens(question);
 if(!query.size)return [];
 const ranked=[];
 for(let i=start;i<recentStart;i++){
 const turn=chronological[i];
 if(turn.role!=='user'||typeof turn.body!=='string')continue;
 const body=redactContact(turn.body).slice(0,500);
 const words=tokens(body);
 const overlap=[...query].filter(t=>words.has(t)).length;
 if(overlap)ranked.push({i,body,score:overlap/Math.sqrt(words.size||1)});
 }
 const seen=new Set();
 return ranked.sort((a,b)=>b.score-a.score||b.i-a.i).filter(x=>{if(seen.has(x.body))return false;seen.add(x.body);return true;}).slice(0,maxRecall).sort((a,b)=>a.i-b.i).map(x=>({role:'user',body:x.body}));
}
