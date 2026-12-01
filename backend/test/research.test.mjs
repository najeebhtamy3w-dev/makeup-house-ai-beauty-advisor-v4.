import test from 'node:test';
import assert from 'node:assert/strict';
import {searchScientificLiterature,handleResearch} from '../src/research.mjs';
test('discovery uses fixed endpoint and marks results unreviewed',async()=>{
 const rows=await searchScientificLiterature('skin barrier',async(url,opts)=>{
 const u=new URL(url);assert.equal(u.hostname,'www.ebi.ac.uk');assert.equal(u.searchParams.get('query'),'skin barrier');assert.equal(opts.redirect,'error');
 return Response.json({resultList:{result:[{id:'123',source:'MED',title:'Study'},{id:'bad',source:'OTHER',title:'Other'}]}});
 });
 assert.equal(rows.length,1);assert.equal(rows[0].reviewStatus,'unreviewed');assert.equal(rows[0].retractionStatus,'not_checked');
});
test('research disabled by default',async()=>{
 const u=new URL('https://test/v1/research/literature?q=skin');assert.equal((await handleResearch(new Request(u),{}, {role:'manager'},u)).status,503);
});
test('employee cannot initiate external search',async()=>{
 const u=new URL('https://test/v1/research/literature?q=skin');assert.equal((await handleResearch(new Request(u),{}, {role:'employee'},u)).status,403);
});
