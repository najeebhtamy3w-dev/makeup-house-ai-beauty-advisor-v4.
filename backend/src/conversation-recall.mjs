import {isExplicitCorrection} from './dialogue-focus.mjs';
import {normalizeArabicForRouting,isTopicReset} from './scientific.mjs';
import {redactContact} from './privacy.mjs';
const tokens=s=>new Set(normalizeArabicForRouting(s).toLowerCase().match(/[\p{L}\p{N}]{3,}/gu)||[]);
// A correction is an anchor, not a new structured fact. Keep the last
// explicit correction related to the query/current topic, even when only
// its immediately preceding user turn has lexical overlap.
export function linkedCorrection(question,chronological,{recentCount=12}={}){
 if(isTopicReset(question)||isExplicitCorrection(question))return null;
 const query=tokens(question);
 if(!query.size)return null;
 let previous=null,chosen=null;
 for(let i=0;i<chronological.length;i++){
  const turn=chronological[i];
  if(turn.role!=='user'||typeof turn.body!=='string')continue;
  if(isTopicReset(turn.body)){previous=null;chosen=null;continue;}
  const turnTokens=tokens(turn.body);
  if(isExplicitCorrection(turn.body)){
   const matches=[...query].some(word=>turnTokens.has(word)||previous?.has(word));
   if(matches)chosen={i,body:redactContact(turn.body).slice(0,500)};
  }
  previous=turnTokens;
 }
 return chosen&&chosen.i<chronological.length-recentCount?chosen:null;
}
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
 const pin=maxRecall>0?linkedCorrection(question,chronological,{recentCount}):null;
 const seen=new Set(pin?[pin.body]:[]);
 const selected=ranked.sort((a,b)=>b.score-a.score||b.i-a.i).filter(x=>{if(seen.has(x.body))return false;seen.add(x.body);return true;}).slice(0,Math.max(0,maxRecall-(pin?1:0)));
 if(pin)selected.push(pin);
 return selected.sort((a,b)=>a.i-b.i).map(x=>({role:'user',body:x.body}));
}
