import {readResearchJSON} from './research-response.mjs';
export async function lookupIngredient(name,fetcher=fetch){
 if(typeof name!=='string'||!name.trim()||name.length>120||/[\u0000-\u001f]/.test(name))throw new Error('Invalid ingredient');
 const url='https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/name/'+encodeURIComponent(name.trim())+'/property/MolecularFormula,MolecularWeight,IUPACName/JSON';
 const r=await fetcher(url,{headers:{Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(12000)});
 if(r.status===404)return [];
 if(!r.ok)throw new Error('Ingredient source unavailable');
 const data=await readResearchJSON(r);
 return (data.PropertyTable?.Properties??[]).slice(0,10).filter(x=>Number.isSafeInteger(x.CID)&&x.CID>0).map(x=>({cid:x.CID,formula:x.MolecularFormula??null,molecularWeight:x.MolecularWeight??null,iupacName:x.IUPACName??null,sourceUrl:'https://pubchem.ncbi.nlm.nih.gov/compound/'+x.CID,reviewStatus:'unreviewed',scope:'chemical_identity_only'}));
}
export async function handleIngredientResearch(request,env,staff,url,fetcher=fetch){
 if(url.pathname!=='/v1/research/ingredients')return null;
 const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
 if(staff.role!=='manager')return json({error:'Forbidden'},403);
 if(request.method!=='GET')return json({error:'Method not allowed'},405);
 const q=url.searchParams.get('q');if(!q||!q.trim()||q.length>120||/[\u0000-\u001f]/.test(q))return json({error:'Invalid query'},400);
 if(env.RESEARCH_ENABLED!=='true')return json({error:'Research unavailable'},503);
 try{return json({results:await lookupIngredient(q,fetcher)});}catch{return json({error:'Ingredient source unavailable'},502);}
}
