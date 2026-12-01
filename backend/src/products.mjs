const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
async function read(request){
 const reader=request.body?.getReader();if(!reader)return null;
 let size=0,raw='';const decoder=new TextDecoder();
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>16384){await reader.cancel();return null;}raw+=decoder.decode(value,{stream:true});}return JSON.parse(raw+decoder.decode());}catch{return null;}finally{reader.releaseLock();}
}
export function validateProduct(p){
 if(!p||typeof p!=='object'||Array.isArray(p)||Object.keys(p).some(k=>!['name','brand','variant','barcode','ingredients','revision'].includes(k)))return null;
 if(typeof p.name!=='string'||!p.name.trim()||p.name.length>250)return null;
 for(const k of ['brand','variant'])if(p[k]!=null&&(typeof p[k]!=='string'||p[k].length>150))return null;
 if(p.barcode!=null&&(typeof p.barcode!=='string'||!/^\d{8,14}$/.test(p.barcode)))return null;
 if(p.ingredients!=null&&(!Array.isArray(p.ingredients)||p.ingredients.length>200||p.ingredients.some(x=>typeof x!=='string'||!x.trim()||x.length>150)))return null;
 return [p.name.trim(),p.brand??null,p.variant??null,p.barcode??null,p.ingredients==null?null:JSON.stringify(p.ingredients)];
}
export async function handleProducts(request,env,staff,url){
 const m=url.pathname.match(/^\/v1\/products(?:\/([A-Za-z0-9_-]{1,80}))?(?:\/(review))?$/);
 if(!m)return null;
 const [,id,review]=m;
 if(!id&&request.method==='GET')return null;
 if(id&&!review&&request.method==='GET'){
 const row=await env.DB.prepare("SELECT id,name,brand,variant,barcode,revision,ingredients_json,review_status FROM products WHERE id=? AND (review_status='verified' OR ?='manager')").bind(id,staff.role).first();
 return row?json({product:row}):json({error:'Not found'},404);
 }
 if(staff.role!=='manager')return json({error:'Forbidden'},403);
 if(!id&&request.method==='POST'){
 const p=validateProduct(await read(request));if(!p)return json({error:'Invalid product'},400);
 const newId=crypto.randomUUID();
 const result=await env.DB.prepare("INSERT INTO products(id,name,brand,variant,barcode,ingredients_json) SELECT ?,?,?,?,?,? WHERE ? IS NULL OR NOT EXISTS(SELECT 1 FROM products WHERE barcode=?)").bind(newId,...p,p[3],p[3]).run();
 return result.meta.changes===1?json({id:newId,revision:1,status:'draft'},201):json({error:'Duplicate barcode'},409);
 }
 if(id&&!review&&request.method==='PUT'){
 const input=await read(request),p=validateProduct(input);if(!p||!Number.isSafeInteger(input.revision)||input.revision<1)return json({error:'Invalid product'},400);
 const result=await env.DB.prepare("UPDATE products SET name=?,brand=?,variant=?,barcode=?,ingredients_json=?,revision=revision+1,review_status='draft',evidence_json=NULL,updated_at=CURRENT_TIMESTAMP WHERE id=? AND revision=? AND (? IS NULL OR NOT EXISTS(SELECT 1 FROM products WHERE barcode=? AND id<>?))").bind(...p,id,input.revision,p[3],p[3],id).run();
 return result.meta.changes===1?json({id,revision:input.revision+1,status:'draft'}):json({error:'Revision or barcode conflict'},409);
 }
 if(id&&review&&request.method==='POST'){
 const p=await read(request);if(!p||!['verified','rejected'].includes(p.status)||!Number.isSafeInteger(p.revision))return json({error:'Invalid review'},400);
 const result=await env.DB.prepare("UPDATE products SET review_status=? WHERE id=? AND revision=? AND review_status='draft'").bind(p.status,id,p.revision).run();
 return result.meta.changes===1?json({id,status:p.status,revision:p.revision}):json({error:'Review conflict'},409);
 }
 return json({error:'Method not allowed'},405);
}
