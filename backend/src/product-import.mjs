import {validateProduct} from './products.mjs';
const json=(x,status=200)=>new Response(JSON.stringify(x),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
export async function handleProductImport(request,env,staff,url){
 if(url.pathname!=='/v1/products/import')return null;
 if(staff.role!=='manager')return json({error:'Forbidden'},403);
 if(request.method!=='POST')return json({error:'Method not allowed'},405);
 const reader=request.body?.getReader();if(!reader)return json({error:'Invalid body'},400);
 let raw='',size=0;const decoder=new TextDecoder();
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>131072){await reader.cancel();return json({error:'Too large'},413);}raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}finally{reader.releaseLock();}
 let input;try{input=JSON.parse(raw);}catch{return json({error:'Invalid JSON'},400);}
 if(!input||!Array.isArray(input.products)||!input.products.length||input.products.length>50||typeof input.dryRun!=='boolean')return json({error:'Invalid batch'},400);
 const seen=new Set(),rows=[],errors=[];
 for(const [i,item] of input.products.entries()){const p=validateProduct(item);if(!p||!p[3]||Object.hasOwn(item,'revision')){errors.push({row:i+1,error:'Invalid product or missing barcode'});continue;}if(seen.has(p[3])){errors.push({row:i+1,error:'Duplicate barcode in batch'});continue;}seen.add(p[3]);rows.push({row:i+1,p});}
 if(errors.length)return json({errors},400);
 for(const {row,p} of rows){if(await env.DB.prepare('SELECT id FROM products WHERE barcode=?').bind(p[3]).first())errors.push({row,error:'Existing barcode'});}
 if(errors.length)return json({errors},409);
 if(input.dryRun)return json({valid:rows.length,imported:0});
 const ids=rows.map(()=>crypto.randomUUID());
 const writes=rows.map(({p},i)=>env.DB.prepare('INSERT INTO products(id,name,brand,variant,barcode,ingredients_json) VALUES(?,?,?,?,?,?)').bind(ids[i],...p));
 writes.push(env.DB.prepare('INSERT INTO audit_events(id,staff_id,action,entity_id) VALUES(?,?,?,?)').bind(crypto.randomUUID(),staff.id,'product_batch_import',JSON.stringify(ids)));
 try{await env.DB.batch(writes);}catch{return json({error:'Batch failed; verify database and barcode conflicts'},409);}
 return json({imported:ids.length,ids,status:'draft'},201);
}
