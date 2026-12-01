const MAX=5*1024*1024;
const json=(body,status)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
function imageType(b){
 if(b.length>=8&&[137,80,78,71,13,10,26,10].every((v,i)=>b[i]===v))return 'image/png';
 if(b.length>=3&&b[0]===255&&b[1]===216&&b[2]===255)return 'image/jpeg';
 if(b.length>=12&&String.fromCharCode(...b.slice(0,4))==='RIFF'&&String.fromCharCode(...b.slice(8,12))==='WEBP')return 'image/webp';
 return null;
}
async function boundedBody(request){
 const reader=request.body?.getReader();if(!reader)return new Uint8Array();
 const chunks=[];let size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>MAX){await reader.cancel();return null;}chunks.push(value);}}
 finally{reader.releaseLock();}
 const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}return bytes;
}
export async function handleImages(request,env,staff,url){
 const match=url.pathname.match(/^\/v1\/products\/([A-Za-z0-9_-]{1,80})\/images(?:\/([A-Za-z0-9_-]{1,80}))?$/);
 if(!match)return null;
 const [,productId,imageId]=match;
 if(!env.IMAGES)return json({error:'Image storage unavailable'},503);
 if(request.method==='POST'&&!imageId){
 if(staff.role!=='manager')return json({error:'Forbidden'},403);
 if(Number(request.headers.get('Content-Length')??0)>MAX)return json({error:'Too large'},413);
 const product=await env.DB.prepare('SELECT id FROM products WHERE id=?').bind(productId).first();
 if(!product)return json({error:'Not found'},404);
 const bytes=await boundedBody(request);if(!bytes)return json({error:'Too large'},413);
 const type=imageType(bytes);if(!type||request.headers.get('Content-Type')!==type)return json({error:'Unsupported image'},415);
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
 const existing=await env.DB.prepare('SELECT id,deletion_pending FROM product_images WHERE product_id=? AND content_hash=?').bind(productId,hash).first();
 if(existing)return existing.deletion_pending?json({error:'Deletion pending'},409):json({id:existing.id,productId,duplicate:true},200);
 const id=crypto.randomUUID(),key='products/'+productId+'/'+id;
 await env.IMAGES.put(key,bytes,{httpMetadata:{contentType:type}});
 try{await env.DB.prepare('INSERT INTO product_images(id,product_id,object_key,content_hash) VALUES(?,?,?,?)').bind(id,productId,key,hash).run();}
 catch(e){await env.IMAGES.delete(key);const duplicate=await env.DB.prepare('SELECT id,deletion_pending FROM product_images WHERE product_id=? AND content_hash=?').bind(productId,hash).first();if(duplicate&&!duplicate.deletion_pending)return json({id:duplicate.id,productId,duplicate:true},200);throw e;}
 return json({id,productId},201);
 }
 if(request.method==='GET'&&imageId){
 const row=await env.DB.prepare('SELECT product_images.object_key FROM product_images JOIN products ON products.id=product_images.product_id WHERE product_images.id=? AND product_images.product_id=? AND product_images.deletion_pending=0 AND (products.review_status=\'verified\' OR ?=\'manager\')').bind(imageId,productId,staff.role).first();
 if(!row)return json({error:'Not found'},404);
 const object=await env.IMAGES.get(row.object_key);if(!object)return json({error:'Not found'},404);
 const type=object.httpMetadata?.contentType;if(!['image/png','image/jpeg','image/webp'].includes(type))return json({error:'Unsupported image'},415);
 return new Response(object.body,{headers:{'Content-Type':type,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','ETag':object.httpEtag}});
 }
 if(request.method==='DELETE'&&imageId){
 if(staff.role!=='manager')return json({error:'Forbidden'},403);
 const row=await env.DB.prepare('SELECT object_key FROM product_images WHERE id=? AND product_id=?').bind(imageId,productId).first();
 if(!row)return json({error:'Not found'},404);
 await env.DB.prepare('UPDATE product_images SET deletion_pending=1 WHERE id=? AND product_id=?').bind(imageId,productId).run();
 await env.IMAGES.delete(row.object_key);
 await env.DB.prepare('DELETE FROM product_images WHERE id=? AND product_id=? AND deletion_pending=1').bind(imageId,productId).run();
 return new Response(null,{status:204});
 }
 return json({error:'Method not allowed'},405);
}
