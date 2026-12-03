import {searchScientificLiterature,publicationFlags,studyDesign} from './research.mjs';
import {readResearchJSON} from './research-response.mjs';
import {redactContact} from './privacy.mjs';
const eutils='https://eutils.ncbi.nlm.nih.gov/entrez/eutils/';
const designs={any:null,randomized_trial:'Randomized Controlled Trial',evidence_synthesis:'Systematic Review',clinical_trial:'Clinical Trial',observational:'Observational Study'};
const publisherScopes=new Set(['evidence_synthesis','randomized_trial','clinical_trial','observational','case_report','review_unspecified','unknown']);
const normal=(name,value)=>{
 if(typeof value!=='string')return null;
 const item=value.trim();
 if(name==='pmid')return /^[1-9][0-9]{0,11}$/.test(item)?item:null;
 if(name==='pmcid')return /^PMC[1-9][0-9]{0,11}$/i.test(item)?item.toUpperCase():null;
 const doi=item.replace(/^https:\/\/doi\.org\//i,'').toLowerCase();
 return /^10\.\d{4,9}\/[a-z0-9._;()\/:+-]{1,100}$/u.test(doi)?doi:null;
};
const identifiers=raw=>Object.fromEntries(['doi','pmid','pmcid'].map(key=>[key,normal(key,raw?.[key])]).filter(([,v])=>v));
function cleanedPhrase(value){
 if(typeof value!=='string'||value.length>60||redactContact(value)!==value||
  !/^[\p{L}\p{M}\p{N} .%+\-]+$/u.test(value)||!/[\p{L}\p{N}]/u.test(value))throw Error('Invalid research phrase');
 return value.trim().replace(/\s+/gu,' ');
}
export function planLiteratureSearch(input){
 if(!input||Array.isArray(input)||typeof input!=='object'||Object.keys(input).length!==3||!Object.hasOwn(designs,input.design))throw Error('Invalid literature plan');
 const ingredient=cleanedPhrase(input.ingredient),outcome=cleanedPhrase(input.outcome),type=designs[input.design];
 const common='"'+ingredient+'" AND "'+outcome+'"';
 return {europe:common+(type?' AND PUB_TYPE:"'+type+'"':''),pubmed:'"'+ingredient+'"[Title/Abstract] AND "'+outcome+'"[Title/Abstract]'+(type?' AND "'+type+'"[Publication Type]':'')};
}
async function pubmedJSON(path,params,fetcher){
 const url=new URL(path,eutils);
 url.search=new URLSearchParams({db:'pubmed',retmode:'json',...params}).toString();
 const response=await fetcher(url.href,{headers:{Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(8000)});
 if(!response.ok)throw Error('PubMed source unavailable');
 return readResearchJSON(response,262144);
}
async function pubmed(query,fetcher){
 const found=await pubmedJSON('esearch.fcgi',{term:query,retmax:'5'},fetcher);
 if(!Array.isArray(found.esearchresult?.idlist))throw Error('Invalid PubMed result');
 const pmids=[...new Set(found.esearchresult.idlist.slice(0,5).map(id=>normal('pmid',id)).filter(Boolean))];
 if(!pmids.length)return [];
 const summaries=await pubmedJSON('esummary.fcgi',{id:pmids.join(',')},fetcher);
 if(!summaries.result||!Array.isArray(summaries.result.uids))throw Error('Invalid PubMed summaries');
 return pmids.flatMap(pmid=>{
  const row=summaries.result[pmid];if(row?.uid!==pmid||typeof row.title!=='string')return [];
  const meta={pubTypeList:{pubType:row.pubtype}};
  const related=Object.fromEntries((Array.isArray(row.articleids)?row.articleids:[]).slice(0,12).filter(x=>x&&['doi','pmc'].includes(x.idtype)).map(x=>[x.idtype==='pmc'?'pmcid':'doi',x.value]));
  return [{title:row.title,...publicationFlags(meta),...studyDesign(meta),identifiers:{...related,pmid},sourceUrl:'https://pubmed.ncbi.nlm.nih.gov/'+pmid+'/'}];
 });
}
function tokens(record){
 return Object.entries(record.identifiers).map(([k,v])=>k+':'+v);
}
function mergeRecords(records){
 const groups=[];
 for(const record of records){
  const keys=tokens(record);
  const matches=groups.filter(group=>group.some(r=>tokens(r).some(id=>keys.includes(id))));
  for(const group of matches)groups.splice(groups.indexOf(group),1);
  groups.push([record,...matches.flat()]);
 }
 return groups.map(group=>{
  const ids={},designsFound=new Set();
  let conflict=false,flagged=false;
  const links=[];
  for(const row of group){
   flagged ||= row.reviewStatus==='quarantined';
   if(publisherScopes.has(row.design)&&row.design!=='unknown')designsFound.add(row.design);
   for(const [key,value] of Object.entries(row.identifiers)){if(ids[key]&&ids[key]!==value)conflict=true;else ids[key]=value;}
   if(!links.some(link=>link.source===row.source&&link.url===row.sourceUrl))links.push({source:row.source,url:row.sourceUrl});
  }
  const status=flagged?'quarantined':conflict?'identity_conflict':'unreviewed';
  return {identifiers:conflict?{}:ids,status,title:status==='unreviewed'?redactContact(group[0].title).slice(0,180):null,
   articleAccess:status!=='unreviewed'?'suppressed':group.some(r=>r.reportedAccess==='open_access_reported'&&r.identifiers.pmcid)?'open_access_reported':group.some(r=>r.reportedAccess==='repository_record_reported'&&r.identifiers.pmcid)?'repository_record_reported':'not_confirmed',
   design:status==='unreviewed'&&designsFound.size===1?[...designsFound][0]:'unknown',links:links.slice(0,4)};
 }).sort((a,b)=>Number(b.status!=='unreviewed')-Number(a.status!=='unreviewed'));
}
export async function researchEvidenceMap(input,scope){
 if(scope.researchEnabled!==true)throw Error('Research map not enabled');
 const plan=planLiteratureSearch(input),fetcher=scope.fetcher??fetch;
 const sources=[['europe_pmc',()=>searchScientificLiterature(plan.europe,fetcher,{includeIdentifiers:true})]];
 if(scope.pubmedEnabled===true)sources.push(['pubmed',()=>pubmed(plan.pubmed,fetcher)]);
 const settled=await Promise.allSettled(sources.map(([,get])=>get()));
 const rows=settled.flatMap((result,i)=>result.status==='fulfilled'?result.value.map(row=>({...row,source:sources[i][0],identifiers:identifiers(row.identifiers)})):[]);
 const records=mergeRecords(rows).slice(0,4);
 return {sources:sources.map(([source],i)=>({source,status:settled[i].status==='fulfilled'?'ok':'unavailable'})),records,
  limitation:'Metadata discovery only. Deduplication never upgrades review status; unavailable sources or absent signals do not establish safety, efficacy or absence of retraction.'};
}
export function researchEvidenceMapSafe(output){
 if(!Array.isArray(output?.records))return false;
 for(const row of output.records){
  if(row.status!=='unreviewed'&&row.title!==null)return false;
  if(!row.links.every(({source,url})=>source==='pubmed'?/^https:\/\/pubmed\.ncbi\.nlm\.nih\.gov\/[1-9][0-9]{0,11}\/$/u.test(url):
   source==='europe_pmc'&&/^https:\/\/europepmc\.org\/article\/(MED|PMC)\/[A-Za-z0-9._-]{1,80}$/u.test(url)))return false;
 }
 const titles=JSON.stringify(output.records.map(row=>row.title));
 return redactContact(titles)===titles;
}
