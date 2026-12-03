import test from 'node:test';
import assert from 'node:assert/strict';
import {availableSemanticTools,executeSemanticTool,researchToolResultSafe} from '../src/semantic-tools.mjs';
import {runAgentLoop} from '../src/agent-loop.mjs';
const call={id:'search1',type:'function',function:{name:'search_scientific_literature',arguments:JSON.stringify({query:'niacinamide barrier'})}};
const source=()=>Response.json({resultList:{result:[{id:'12345678',source:'MED',title:'Trial title',abstractText:'Reported cosmetic study. Contact person@example.com',pubType:'Randomized Controlled Trial'},{id:'23456789',source:'MED',title:'Withdrawn study',pubType:'Retracted Publication'}]}});
test('live scientific search tool is absent unless research is enabled',()=>{
 assert.equal(availableSemanticTools({}).some(t=>t.function.name===call.function.name),false);
 assert.equal(availableSemanticTools({RESEARCH_ENABLED:'true'}).some(t=>t.function.name===call.function.name),true);
});
test('tool calls actual fixed source transport and keeps retractions quarantined without verified claims',async()=>{
 const output=await executeSemanticTool(null,call,{researchEnabled:true,fetcher:async url=>{assert.ok(url.startsWith('https://www.ebi.ac.uk/europepmc/webservices/rest/search?'));assert.equal(new URL(url).searchParams.get('query'),'niacinamide barrier');return source();}});
 assert.equal(output.results[0].design,'randomized_trial');assert.equal(output.results[0].reviewStatus,'unreviewed');assert.equal(output.results[1].reviewStatus,'quarantined');assert.ok(!JSON.stringify(output).includes('person@example.com'));assert.ok(researchToolResultSafe(output));
 assert.equal(researchToolResultSafe({...output,results:[{...output.results[0],sourceUrl:'https://evil.test/article'}]}),false);
});
test('scope, personal data and arbitrary URL fields are rejected before network',async()=>{
 for(const args of [{query:'call 777123456'},{query:'trial',url:'https://evil.test'}])await assert.rejects(executeSemanticTool(null,{...call,function:{...call.function,arguments:JSON.stringify(args)}},{researchEnabled:true,fetcher:()=>{throw Error('network must not run');}}),/Invalid research scope/);
 await assert.rejects(executeSemanticTool(null,call,{}),/Invalid research scope/);
});
test('central GPT native tool loop executes scientific search and receives bounded sourced results',async()=>{
 let modelCalls=0,sourceCalls=0,authorizations=0;
 const result=await runAgentLoop({RESEARCH_ENABLED:'true',OPENROUTER_API_KEY:'synthetic',OPENROUTER_MODEL:'test'},{instructions:'scientific test',input:'question',maxOutputTokens:100},{authorize:async()=>{authorizations++;return true;},capMicro:100,perCallReserveMicro:50,fetcher:async(url,options)=>{
 if(url.startsWith('https://www.ebi.ac.uk/')){sourceCalls++;return source();}
 const body=JSON.parse(options.body);modelCalls++;if(modelCalls===1)return Response.json({choices:[{finish_reason:'tool_calls',message:{tool_calls:[call]}}],usage:{cost:0.000001}});
 assert.ok(body.messages.some(m=>m.role==='tool'&&m.content.includes('https://europepmc.org/article/MED/12345678')));return Response.json({choices:[{finish_reason:'stop',message:{content:'{"kind":"clarification"}'}}],usage:{cost:0.000001}});
 }});
 assert.equal(modelCalls,2);assert.equal(sourceCalls,1);assert.equal(result.actualMicro,2);assert.ok(authorizations>=3);
});
test('source errors propagate without invented studies or fallback answer',async()=>{
 await assert.rejects(executeSemanticTool(null,call,{researchEnabled:true,fetcher:async()=>new Response('',{status:503})}),/Research source unavailable/);
});
