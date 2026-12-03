import test from 'node:test';
import assert from 'node:assert/strict';
import {sqliteFixture} from '../test-support/sqlite.mjs';
import {handleVision,validateVisionExtraction} from '../src/vision.mjs';
import {generateRouter} from '../src/openrouter.mjs';
const extracted={identity:{name:'Label product',brand:'Brand',variant:null,size:'50ml',barcode:null},ocrText:'Glycerin',ingredients:['Glycerin'],warnings:[],quality:{usable:true,issues:[]},uncertainties:[]};
const input={requestId:'r1',expectedRevision:1,imageIds:['i'],confirmedProductOnly:true};
const reviewed={expectedRevision:1,confirmed:true,product:{name:'Label product',brand:'Brand',variant:null,barcode:null,ingredients:['Glycerin']}};
function fixture(){
 const {sqlite,DB}=sqliteFixture();sqlite.exec("INSERT INTO staff VALUES('m','manager',1),('other','manager',1),('e','employee',1); INSERT INTO products(id,name,review_status) VALUES('p','Product','draft'),('q','Other','draft'); INSERT INTO product_images(id,product_id,object_key) VALUES('i','p','products/p/i');");
 sqlite.prepare('INSERT INTO ai_budget(month,limit_micro,spent,reserved) VALUES(?,1000000,0,0)').run(new Date().toISOString().slice(0,7));
 const bytes=new Uint8Array(40);bytes.set([137,80,78,71,13,10,26,10]);const v=new DataView(bytes.buffer);v.setUint32(8,13);bytes.set([73,72,68,82],12);v.setUint32(16,128);v.setUint32(20,128);
 const env={DB,AI_ENABLED:'true',AI_VISION_ENABLED:'true',AI_PROVIDER:'openrouter',OPENROUTER_API_KEY:'synthetic-test',OPENROUTER_MODEL:'openai/test',AI_REQUEST_RESERVE_MICRO:'10000',IMAGES:{get:async()=>({size:bytes.length,httpMetadata:{contentType:'image/png'},body:new Response(bytes).body})}};
 let calls=0;const fetcher=async(url,opts)=>{if(url.endsWith('/key'))return {ok:true,json:async()=>({data:{limit:1,limit_remaining:1,usage:0,limit_reset:null,include_byok_in_limit:true}})};calls++;const body=JSON.parse(opts.body);assert.equal(body.messages[1].content[1].type,'image_url');assert.ok(body.messages[1].content[1].image_url.url.startsWith('data:image/png;base64,'));return {ok:true,json:async()=>({choices:[{finish_reason:'stop',message:{content:JSON.stringify(extracted)}}],usage:{cost:0.001},model:'openai/test'})};};
 const request=(suffix='',method='POST',body=input,staff={id:'m',role:'manager'},extra={},fetchOverride=fetcher)=>{const url=new URL('https://test/v1/products/p/vision'+suffix);return handleVision(new Request(url,{method,...(method==='GET'?{}:{body:JSON.stringify(body)})}),{...env,...extra},staff,url,fetchOverride);};
 return {sqlite,DB,env,request,bytes,get calls(){return calls;},fetcher};
}
test('strict extraction preserves uncertainty and rejects invented schema and financial fields',()=>{
 assert.ok(validateVisionExtraction(extracted));
 for(const invalid of [{...extracted,price:1},{...extracted,identity:{...extracted.identity,barcode:'invented'}},{...extracted,ingredients:[true]},{...extracted,quality:{usable:true,issues:['safe']}}])assert.equal(validateVisionExtraction(invalid),null);
});
test('vision requires manager, explicit product-only confirmation and enabled configuration',async()=>{
 const f=fixture();assert.equal((await f.request('', 'POST',input,{id:'e',role:'employee'})).status,403);
 assert.equal((await f.request('', 'POST',{...input,confirmedProductOnly:false})).status,400);
 assert.equal((await f.request('', 'POST',input,undefined,{AI_VISION_ENABLED:'false'})).status,503);assert.equal(f.calls,0);
});
test('private R2 image bytes reach vision, settle budget, and remain unverified until human confirmation',async()=>{
 const f=fixture();const response=await f.request();assert.equal(response.status,201);const out=await response.json();assert.equal(out.scientificVerified,false);assert.equal(out.status,'needs_human_review');assert.equal(f.calls,1);
 const budget=f.sqlite.prepare('SELECT spent,reserved FROM ai_budget').get();assert.equal(budget.spent,1000);assert.equal(budget.reserved,0);assert.equal(f.sqlite.prepare("SELECT review_status FROM products WHERE id='p'").get().review_status,'draft');
 assert.equal((await f.request('/r1','GET',null,{id:'other',role:'manager'})).status,404);
 assert.equal((await f.request('/r1','GET')).status,200);
});
test('exact retries do not invoke paid inference again; conflicting request identity rejected',async()=>{
 const f=fixture();await f.request();const retry=await (await f.request()).json();assert.equal(retry.idempotent,true);assert.equal(f.calls,1);assert.equal((await f.request('','POST',{...input,imageIds:['other']})).status,409);
});
test('foreign images, hash mismatch and undersized images block inference',async()=>{
 for(const mode of ['foreign','hash','quality']){const f=fixture();if(mode==='foreign')f.sqlite.exec("UPDATE product_images SET product_id='q' WHERE id='i'");if(mode==='hash')f.sqlite.exec("UPDATE product_images SET content_hash='wrong' WHERE id='i'");if(mode==='quality')new DataView(f.bytes.buffer).setUint32(16,2);assert.equal((await f.request()).status,422);assert.equal(f.calls,0);}
});
test('provider cap verification and reservation fail closed before paid inference',async()=>{
 const f=fixture();const denied=async()=>({ok:true,json:async()=>({data:{limit:null}})});assert.equal((await f.request('', 'POST',input,undefined,{},denied)).status,503);assert.equal(f.calls,0);assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM ai_requests').get().n,0);
 f.sqlite.exec('UPDATE ai_budget SET spent=1000000');assert.equal((await f.request()).status,503);assert.equal(f.calls,0);
});
test('upstream failure retains reservation as uncertain without fake OCR',async()=>{
 const f=fixture();const fail=async(url,opts)=>url.endsWith('/key')?f.fetcher(url,opts):{ok:false,status:502};assert.equal((await f.request('', 'POST',input,undefined,{},fail)).status,503);assert.equal(f.sqlite.prepare('SELECT status FROM vision_proposals').get().status,'uncertain');assert.equal(f.sqlite.prepare('SELECT reserved FROM ai_budget').get().reserved,10000);assert.equal(f.sqlite.prepare('SELECT extraction_json FROM vision_proposals').get().extraction_json,null);
});
test('invalid or truncated extraction never becomes product knowledge',async()=>{
 const f=fixture();const invalid=async(url,opts)=>url.endsWith('/key')?f.fetcher(url,opts):{ok:true,json:async()=>({choices:[{finish_reason:'stop',message:{content:'{"identity":"fiction"}'}}],usage:{cost:0.001}})};assert.equal((await f.request('', 'POST',input,undefined,{},invalid)).status,422);assert.equal(f.sqlite.prepare('SELECT status FROM vision_proposals').get().status,'failed');assert.equal(f.sqlite.prepare("SELECT revision FROM products WHERE id='p'").get().revision,1);
});
test('review confirmation updates draft exactly once, preserving optimistic revision and audit',async()=>{
 const f=fixture();await f.request();assert.equal((await f.request('/r1/confirm','POST',reviewed)).status,200);assert.equal((await (await f.request('/r1/confirm','POST',reviewed)).json()).idempotent,true);const row=f.sqlite.prepare("SELECT revision,review_status,ingredients_json FROM products WHERE id='p'").get();assert.equal(row.revision,2);assert.equal(row.review_status,'draft');assert.equal(row.ingredients_json,'["Glycerin"]');assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM audit_events WHERE action='vision_identity_confirmed'").get().n,1);
});
test('stale product, changed image and unconfirmed or unusable source cannot be accepted',async()=>{
 for(const mode of ['revision','image','unusable','unconfirmed']){const f=fixture();await f.request();let body=reviewed;if(mode==='revision')f.sqlite.exec("UPDATE products SET revision=2 WHERE id='p'");if(mode==='image')new DataView(f.bytes.buffer).setUint32(16,256);if(mode==='unusable')f.sqlite.prepare('UPDATE vision_proposals SET extraction_json=?').run(JSON.stringify({...extracted,quality:{usable:false,issues:['unreadable_label']}}));if(mode==='unconfirmed')body={...reviewed,confirmed:false};assert.ok([400,409,422].includes((await f.request('/r1/confirm','POST',body)).status));assert.equal(f.sqlite.prepare('SELECT status FROM vision_proposals').get().status,'needs_human_review');}
});
test('confirmation audit failure rolls back product and proposal together',async()=>{
 const f=fixture();await f.request();f.sqlite.exec("CREATE TRIGGER fail_vision_audit BEFORE INSERT ON audit_events WHEN NEW.action='vision_identity_confirmed' BEGIN SELECT RAISE(ABORT,'test'); END");assert.equal((await f.request('/r1/confirm','POST',reviewed)).status,503);assert.equal(f.sqlite.prepare("SELECT revision FROM products WHERE id='p'").get().revision,1);assert.equal(f.sqlite.prepare('SELECT status FROM vision_proposals').get().status,'needs_human_review');
});
test('transport rejects remote image URLs and oversized image inputs without network',async()=>{
 for(const imageInputs of [['https://test/private'],['data:image/png;base64,'+'a'.repeat(2800001)]])await assert.rejects(generateRouter({OPENROUTER_API_KEY:'test',OPENROUTER_MODEL:'test'},{instructions:'test',input:'test',maxOutputTokens:10,imageInputs},()=>{throw Error('network must not run');}),/Invalid image input/);
});
