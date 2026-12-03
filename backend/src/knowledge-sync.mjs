const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
export async function handleKnowledgeSync(request,env,staff,url){
 if(url.pathname!=='/v1/knowledge/sync')return null;
 if(!['manager','employee'].includes(staff?.role))return json({error:'Forbidden'},403);
 if(request.method!=='POST')return json({error:'Method not allowed'},405);
 let raw='',size=0;const reader=request.body?.getReader();if(!reader)return json({error:'Invalid sync input'},400);
 try{const decoder=new TextDecoder();while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>4096){await reader.cancel();return json({error:'Sync input too large'},413);}raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}catch{return json({error:'Invalid sync input'},400);}finally{reader.releaseLock();}
 let input;try{input=JSON.parse(raw);}catch{return json({error:'Invalid sync input'},400);}
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length!==1||!Array.isArray(input.productIds)||input.productIds.length<1||input.productIds.length>20||input.productIds.some(id=>typeof id!=='string'||! /^[A-Za-z0-9_-]{1,80}$/.test(id))||new Set(input.productIds).size!==input.productIds.length)return json({error:'One to twenty unique product identities required'},400);
 try{
 const rows=await env.DB.prepare("SELECT id,name,brand,variant,barcode,revision,review_status,ingredients_json FROM products WHERE review_status='verified' AND id IN ("+input.productIds.map(()=>'?').join(',')+")").bind(...input.productIds).all();
 const map=new Map(rows.results.map(p=>[p.id,p])),products=[],invalidatedIds=[];
 for(const id of input.productIds){const p=map.get(id);if(!p){invalidatedIds.push(id);continue;}if(!Number.isSafeInteger(p.revision)||p.revision<1||typeof p.name!=='string'||!p.name.trim()||p.name.length>250)throw Error('Invalid catalog identity');for(const [field,max] of [['brand',150],['variant',150],['barcode',14]])if(p[field]!==null&&(typeof p[field]!=='string'||p[field].length>max))throw Error('Invalid catalog field');if(p.barcode!==null&&! /^\d{8,14}$/.test(p.barcode))throw Error('Invalid barcode');if(p.ingredients_json!==null){const list=JSON.parse(p.ingredients_json);if(!Array.isArray(list)||list.length>200||list.some(value=>typeof value!=='string'||!value.trim()||value.length>150))throw Error('Invalid INCI');}products.push(p);}
 const body={products,invalidatedIds,source:'verified_catalog',readOnly:true,scientificApproval:false,availabilityIncluded:false};
 if(new TextEncoder().encode(JSON.stringify(body)).length>524288)return json({error:'Sync response exceeds bound; split the requested identities',suggestedMaxItems:1},413);
 return json(body);
 }catch{return json({error:'Verified knowledge sync unavailable'},503);}
}
