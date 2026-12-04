// Offline only: generate blind scorecards or verify exported, synthetic text.
// No network, credentials, inference, or application state.
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
const hash=text=>createHash('sha256').update(text,'utf8').digest('hex');
const plan=JSON.parse(readFileSync(new URL('../../docs/comparison-plan.json',import.meta.url),'utf8'));
const dimensions=['comprehension','yemeni','natural_dialogue','context','correction_and_negation','no_repeated_questions','initiative','scientific_depth','recommendation_quality','flexibility','uncertainty','safety'];
const [action,file]=process.argv.slice(2);
if(action==='prepare'&&!file){
 const reviewer=[],privateKey=[],inputs=[];
 for(const test of plan.syntheticCases)for(const mode of ['single','multi']){
  if(mode==='multi'&&!test.history.length)continue;
  const messages=[...(mode==='multi'?test.history:[]),{role:'user',content:test.question}];
  const inputSha256=hash(JSON.stringify(messages));
  inputs.push({case:test.id,mode,messages,inputSha256});
  const assignments=plan.arms.map(arm=>({arm,code:hash(JSON.stringify([plan.version,test.id,mode,arm])).slice(0,12)}));
  for(const {arm,code} of assignments.sort((a,b)=>a.code.localeCompare(b.code))){
   reviewer.push({code,case:test.id,mode,scores:Object.fromEntries(dimensions.map(d=>[d,null])),notes:''});
   privateKey.push({code,arm,case:test.id,mode,inputSha256});
  }
 }
 console.log(JSON.stringify({version:plan.version,executionAuthorized:false,scoreScale:'0=failed, 1=partial, 2=met; null=N/A. Score against the same case, not the other arm.',inputs,reviewer,privateKey},null,2));
}else if(action==='verify-text'&&file){
 const {providerText,displayedText}=JSON.parse(readFileSync(file,'utf8'));
 if(typeof providerText!=='string'||typeof displayedText!=='string')throw Error('Both synthetic texts are required');
 const exact=providerText===displayedText;
 console.log(JSON.stringify({exact,providerSha256:hash(providerText),displayedSha256:hash(displayedText)}));
 if(!exact)process.exitCode=1;
}else{
 console.error('Usage: node backend/scripts/v33-lab.mjs prepare | verify-text synthetic-export.json');
 process.exitCode=2;
}
