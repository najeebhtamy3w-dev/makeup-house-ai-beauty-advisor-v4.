import {readResearchJSON} from './research-response.mjs';
// Europe PMC CORE relations use display labels (e.g. "Retraction in").
const advisoryRelations=new Set(['retractionin','retractionof','expressionofconcernin','expressionofconcernfor','retractedandrepublishedin','retractedandrepublishedfrom']);
export function publicationFlags(record){
 const types=Array.isArray(record.pubTypeList?.pubType)?record.pubTypeList.pubType:[];
 const label=[record.pubType,...types].filter(x=>typeof x==='string').join(' ').toLowerCase();
 const linked=record.commentCorrectionList?.commentCorrection;
 const advisory=Array.isArray(linked)&&linked.some(row=>typeof row?.type==='string'&&advisoryRelations.has(row.type.toLowerCase().replace(/[^a-z]/g,'')));
 const flagged=/retract|withdraw|expression of concern/.test(label)||advisory;
 return {retractionStatus:flagged?'flagged':'not_checked',reviewStatus:flagged?'quarantined':'unreviewed'};
}
export function studyDesign(record){
 const types=[record.pubType,...(Array.isArray(record.pubTypeList?.pubType)?record.pubTypeList.pubType:[])].filter(x=>typeof x==='string').join(' ').toLowerCase();
 const design=/systematic review|meta-analysis/.test(types)?'evidence_synthesis':/randomized controlled trial/.test(types)?'randomized_trial':/clinical trial/.test(types)?'clinical_trial':/observational study/.test(types)?'observational':/case reports?/.test(types)?'case_report':/review/.test(types)?'review_unspecified':'unknown';
 return {design,qualityStatus:'not_assessed',requiresMethodologyReview:true};
}
export async function searchScientificLiterature(query,fetcher=fetch,{includeIdentifiers=false}={}){
 if(typeof query!=='string'||!query.trim()||query.length>180||/[\u0000-\u001f]/.test(query))throw new Error('Invalid query');
 const url=new URL('https://www.ebi.ac.uk/europepmc/webservices/rest/search');
 url.searchParams.set('query',query.trim());url.searchParams.set('format','json');url.searchParams.set('pageSize','10');url.searchParams.set('resultType','core');
 const response=await fetcher(url.href,{headers:{Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(12000)});
 if(!response.ok)throw new Error('Research source unavailable');
 const data=await readResearchJSON(response);
 return (data.resultList?.result??[]).slice(0,10).filter(x=>x&&typeof x.title==='string'&&typeof x.id==='string'&&/^[A-Za-z0-9._-]{1,80}$/.test(x.id)&&['MED','PMC'].includes(x.source)).map(x=>({
 id:x.source+':'+x.id,title:x.title.slice(0,500),abstract:typeof x.abstractText==='string'?x.abstractText.slice(0,4000):null,
 sourceUrl:'https://europepmc.org/article/'+x.source+'/'+x.id,year:x.pubYear??null,
 publicationType:x.pubType??null,...publicationFlags(x),...studyDesign(x),...(includeIdentifiers?{reportedAccess:x.isOpenAccess==='Y'&&x.inPMC==='Y'?'open_access_reported':x.inPMC==='Y'?'repository_record_reported':'not_confirmed',identifiers:{doi:x.doi,pmid:x.pmid??(x.source==='MED'?x.id:null),pmcid:x.pmcid??(x.source==='PMC'?x.id:null)}}:{})
 }));
}
export async function handleResearch(request,env,staff,url,fetcher=fetch){
 if(url.pathname!=='/v1/research/literature')return null;
 const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
 if(staff.role!=='manager')return json({error:'Forbidden'},403);
 if(request.method!=='GET')return json({error:'Method not allowed'},405);
 const q=url.searchParams.get('q');
 if(!q||!q.trim()||q.length>180||/[\u0000-\u001f]/.test(q))return json({error:'Invalid query'},400);
 if(env.RESEARCH_ENABLED!=='true')return json({error:'Research unavailable'},503);
 try{return json({results:await searchScientificLiterature(q,fetcher)});}catch{return json({error:'Research source unavailable'},502);}
}
