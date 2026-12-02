const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
export function validateBatch(input){
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length!==5||Object.keys(input).some(k=>!['label','quantity','expiryDate','productRevision','expectedRevision'].includes(k)))return null;
 if(typeof input.label!=='string'||!input.label.trim()||input.label.length>80||/[\p{C}]/u.test(input.label))return null;
 if(!Number.isSafeInteger(input.quantity)||input.quantity<0||input.quantity>1000000)return null;
 if(!Number.isSafeInteger(input.productRevision)||input.productRevision<1||!Number.isSafeInteger(input.expectedRevision)||input.expectedRevision<0||input.expectedRevision>=2147483647)return null;
 if(input.expiryDate!==null){
 if(typeof input.expiryDate!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(input.expiryDate))return null;
 const parsed=new Date(input.expiryDate+'T00:00:00Z');
 if(!Number.isFinite(parsed.getTime())||parsed.toISOString().slice(0,10)!==input.expiryDate)return null;
 }
 return {...input,label:input.label.trim()};
}
async function read(request){
 const reader=request.body?.getReader();if(!reader)return null;
 let length=0,raw='';const decoder=new TextDecoder();
 try{while(true){const {done,value}=await reader.read();if(done)break;length+=value.length;if(length>4096){await reader.cancel();return null;}raw+=decoder.decode(value,{stream:true});}return JSON.parse(raw+decoder.decode());}
 catch{return null;}finally{reader.releaseLock();}
}
export function inventoryDate(now=new Date()){
 const parts=new Intl.DateTimeFormat('en',{timeZone:'Asia/Aden',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);
 const value=type=>parts.find(part=>part.type===type).value;
 return value('year')+'-'+value('month')+'-'+value('day');
}
export async function localAvailability(db,productId,role='employee',today=inventoryDate()){
 const row=await db.prepare(`SELECT p.revision AS productRevision,COUNT(b.id) AS batchCount,
 COALESCE(SUM(CASE WHEN b.product_revision=p.revision AND b.expires_on>=? THEN b.quantity ELSE 0 END),0) AS availableQuantity,
 COALESCE(SUM(CASE WHEN b.product_revision=p.revision AND b.expires_on<? THEN b.quantity ELSE 0 END),0) AS expiredQuantity,
 COALESCE(SUM(CASE WHEN b.product_revision=p.revision AND b.expires_on IS NULL THEN b.quantity ELSE 0 END),0) AS unknownExpiryQuantity,
 COALESCE(SUM(CASE WHEN b.product_revision<>p.revision THEN b.quantity ELSE 0 END),0) AS staleQuantity,
 MIN(CASE WHEN b.product_revision=p.revision AND b.expires_on>=? AND b.quantity>0 THEN b.expires_on ELSE NULL END) AS nearestExpiry
 FROM products p LEFT JOIN inventory_batches b ON b.product_id=p.id
 WHERE p.id=? AND (p.review_status='verified' OR ?='manager') GROUP BY p.id`).bind(today,today,today,productId,role).first();
 if(!row)return null;
 const status=row.availableQuantity>0?'available':row.batchCount===0||row.unknownExpiryQuantity>0||row.staleQuantity>0?'unknown':'unavailable';
 const result={productId,asOf:today,timeZone:'Asia/Aden',status,...row,limitation:'Recorded batch availability only. Expired, unknown-expiry and stale-product-revision quantities are excluded. Not evidence of cosmetic suitability or physical stock verification.'};
 if(!inventoryResultSafe(result))throw Error('Invalid inventory aggregate');
 return result;
}
export async function handleInventory(request,env,staff,url){
 const match=url.pathname.match(/^\/v1\/products\/([A-Za-z0-9_-]{1,80})\/(availability|batches)(?:\/([A-Za-z0-9_-]{1,80}))?$/);
 if(!match)return null;
 const [,productId,resource,batchId]=match;
 if((resource==='batches')&&staff.role!=='manager')return json({error:'Forbidden'},403);
 if(resource==='availability'&&batchId)return json({error:'Not found'},404);
 if(request.method!=='GET'&&!(resource==='batches'&&batchId&&request.method==='PUT'))return json({error:'Method not allowed'},405);
 try{
 if(request.method==='GET'){
 const availability=await localAvailability(env.DB,productId,staff.role);
 if(!availability)return json({error:'Product not found'},404);
 if(resource==='availability')return json({availability});
 if(batchId){const batch=await env.DB.prepare('SELECT id,label,quantity,expires_on,product_revision,revision,updated_at FROM inventory_batches WHERE id=? AND product_id=?').bind(batchId,productId).first();return batch?json({batch,availability}):json({error:'Batch not found'},404);}
 const cursor=url.searchParams.get('before');if(cursor!==null&&!/^[1-9][0-9]{0,14}$/.test(cursor))return json({error:'Invalid cursor'},400);
 const rows=await env.DB.prepare('SELECT rowid AS cursor,id,label,quantity,expires_on,product_revision,revision,updated_at FROM inventory_batches WHERE product_id=? AND rowid<? ORDER BY rowid DESC LIMIT 100').bind(productId,cursor===null?Number.MAX_SAFE_INTEGER:Number(cursor)).all();
 return json({availability,batches:rows.results.map(({cursor,...r})=>r),nextCursor:rows.results.length===100?String(rows.results.at(-1).cursor):null});
 }
 const input=validateBatch(await read(request));if(!input)return json({error:'Invalid batch'},400);
 const product=await env.DB.prepare('SELECT revision FROM products WHERE id=?').bind(productId).first();
 if(!product)return json({error:'Product not found'},404);
 if(product.revision!==input.productRevision)return json({error:'Product revision changed'},409);
 const {label,quantity,expiryDate,productRevision,expectedRevision}=input;
 const statement=expectedRevision===0?
 env.DB.prepare('INSERT OR IGNORE INTO inventory_batches(id,product_id,label,quantity,expires_on,product_revision,updated_by) SELECT ?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM products WHERE id=? AND revision=?)').bind(batchId,productId,label,quantity,expiryDate,productRevision,staff.id,productId,productRevision):
 env.DB.prepare('UPDATE inventory_batches SET label=?,quantity=?,expires_on=?,product_revision=?,revision=revision+1,updated_by=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND product_id=? AND revision=? AND EXISTS(SELECT 1 FROM products WHERE id=? AND revision=?) AND NOT EXISTS(SELECT 1 FROM inventory_batches WHERE product_id=? AND label=? AND id<>?)').bind(label,quantity,expiryDate,productRevision,staff.id,batchId,productId,expectedRevision,productId,productRevision,productId,label,batchId);
 const result=await env.DB.batch([statement,env.DB.prepare('INSERT INTO audit_events(id,staff_id,action,entity_id) SELECT ?,?,?,? WHERE changes()=1').bind(crypto.randomUUID(),staff.id,expectedRevision===0?'inventory_batch_created':'inventory_batch_updated',batchId)]);
 if(result[0].meta.changes!==1){
 const existing=await env.DB.prepare('SELECT label,quantity,expires_on,product_revision,revision FROM inventory_batches WHERE id=? AND product_id=?').bind(batchId,productId).first();
 if(existing&&existing.revision===expectedRevision+1&&existing.label===label&&existing.quantity===quantity&&existing.expires_on===expiryDate&&existing.product_revision===productRevision)return json({id:batchId,revision:existing.revision,idempotent:true});
 return json({error:'Batch or revision conflict'},409);
 }
 return json({id:batchId,revision:expectedRevision+1},expectedRevision===0?201:200);
 }catch{return json({error:'Inventory unavailable; verify schema and retry safely'},503);}
}
export const inventoryTool={type:'function',function:{name:'check_local_availability',description:'Inventory specialist: check recorded unexpired batch availability for an explicitly selected product. Stock is not evidence of safety or suitability. Show results in the structured availability panel, not scientific product claims.',parameters:{type:'object',properties:{productId:{type:'string'}},required:['productId'],additionalProperties:false}}};
// Typed inventory fields contain dates and quantities, not free-form personal data.
export function inventoryResultSafe(result){
 const fields=['productId','productRevision','asOf','timeZone','status','batchCount','availableQuantity','expiredQuantity','unknownExpiryQuantity','staleQuantity','nearestExpiry','limitation'];
 if(!result||typeof result!=='object'||Array.isArray(result)||Object.keys(result).length!==fields.length||Object.keys(result).some(k=>!fields.includes(k)))return false;
 if(typeof result.productId!=='string'||! /^[A-Za-z0-9_-]{1,80}$/.test(result.productId)||!Number.isSafeInteger(result.productRevision)||result.productRevision<1||!['available','unavailable','unknown'].includes(result.status))return false;
 if(!['batchCount','availableQuantity','expiredQuantity','unknownExpiryQuantity','staleQuantity'].every(k=>Number.isSafeInteger(result[k])&&result[k]>=0))return false;
 const expected=result.availableQuantity>0?'available':result.batchCount===0||result.unknownExpiryQuantity>0||result.staleQuantity>0?'unknown':'unavailable';
 if(result.status!==expected||(result.availableQuantity>0?result.nearestExpiry===null||result.nearestExpiry<result.asOf:result.nearestExpiry!==null))return false;
 const date=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;
 return result.timeZone==='Asia/Aden'&&date(result.asOf)&&(result.nearestExpiry===null||date(result.nearestExpiry))&&result.limitation==='Recorded batch availability only. Expired, unknown-expiry and stale-product-revision quantities are excluded. Not evidence of cosmetic suitability or physical stock verification.';
}
