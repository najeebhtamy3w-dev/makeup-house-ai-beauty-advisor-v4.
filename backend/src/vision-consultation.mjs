import {validateProduct} from './products.mjs';
import {customerCloudSnapshot,customerCloudWriteCondition} from './customer-authorization.mjs';
const id=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(value);
export async function visionConsultationScope(db,staff,consultationId){
 if(staff?.role!=='manager'||!id(staff.id)||!id(consultationId))return {error:403};
 const row=await db.prepare("SELECT c.customer_id FROM consultations c JOIN staff s ON s.id=c.staff_id WHERE c.id=? AND c.staff_id=? AND s.active=1 AND s.role='manager'").bind(consultationId,staff.id).first();
 if(!row)return {error:404};
 const customerId=row.customer_id??null;
 const cloud=customerId===null?null:await customerCloudSnapshot(db,staff,customerId);
 if(cloud?.error)return cloud;
 const guard=cloud?customerCloudWriteCondition(staff,customerId,cloud):null;
 return {consultationId,sql:"EXISTS(SELECT 1 FROM consultations c JOIN staff s ON s.id=c.staff_id WHERE c.id=? AND c.staff_id=? AND c.customer_id IS ? AND s.active=1 AND s.role='manager')"+(guard?' AND '+guard.sql:''),
  args:[consultationId,staff.id,customerId,...(guard?.args??[])]};
}
export async function checkVisionGuard(db,guard){
 return Boolean(await db.prepare('SELECT 1 AS ok WHERE '+guard.sql).bind(...guard.args).first());
}
export async function confirmedVisionIdentity(db,staff,consultationId,proposalId){
 const scope=await visionConsultationScope(db,staff,consultationId);
 if(scope.error)return scope;
 const row=await db.prepare(`SELECT v.id,v.product_id,v.product_revision,v.images_json,v.extraction_json,v.confirm_json,v.confirm_token,v.status,
  p.revision,p.review_status,p.barcode,p.name,p.brand,p.variant,p.ingredients_json
  FROM vision_proposals v JOIN products p ON p.id=v.product_id WHERE v.id=? AND v.staff_id=? AND v.consultation_id=?`).bind(proposalId,staff.id,consultationId).first();
 if(!row)return {error:404};
 if(row.status!=='confirmed'||!row.confirm_token||row.review_status!=='verified'||row.revision!==row.product_revision+1)return {error:409};
 let images,reported,reviewed;
 try{images=JSON.parse(row.images_json);reported=JSON.parse(row.extraction_json);reviewed=JSON.parse(row.confirm_json);}catch{return {error:409};}
 if(!Array.isArray(images)||!images.length||images.length>3||new Set(images.map(image=>image?.id)).size!==images.length||
  images.some(image=>!id(image?.id)||(image.contentHash!==null&&typeof image.contentHash!=='string'))||
  !reported?.quality?.usable||reviewed?.expectedRevision!==row.product_revision||!reviewed.product)return {error:409};
 const approved=validateProduct(reviewed.product);
 if(!approved||JSON.stringify(approved)!==JSON.stringify([row.name,row.brand,row.variant,row.barcode,row.ingredients_json]))return {error:409};
 // Pack exact snapshots into one bound JSON value so the advisor's
 // combined memory and vision write guard stays below the D1 bind limit.
 const snapshot={proposalId,consultationId,staffId:staff.id,token:row.confirm_token,imagesJSON:row.images_json,
  extractionJSON:row.extraction_json,confirmJSON:row.confirm_json,product:row.product_id,revision:row.revision,
  barcode:row.barcode,name:row.name,brand:row.brand,variant:row.variant,ingredientsJSON:row.ingredients_json,
  assets:images.map(image=>({id:image.id,contentHash:image.contentHash}))};
 const guard={sql:scope.sql+` AND EXISTS(SELECT 1 FROM vision_proposals v JOIN products p ON p.id=v.product_id
 CROSS JOIN (SELECT json(?) AS doc) bound
 WHERE v.id=json_extract(doc,'$.proposalId') AND v.consultation_id=json_extract(doc,'$.consultationId')
 AND v.staff_id=json_extract(doc,'$.staffId') AND v.status='confirmed' AND v.confirm_token=json_extract(doc,'$.token')
 AND v.images_json IS json_extract(doc,'$.imagesJSON') AND v.extraction_json IS json_extract(doc,'$.extractionJSON')
 AND v.confirm_json IS json_extract(doc,'$.confirmJSON') AND p.id=json_extract(doc,'$.product')
 AND p.revision=json_extract(doc,'$.revision') AND p.review_status='verified'
 AND p.barcode IS json_extract(doc,'$.barcode') AND p.name IS json_extract(doc,'$.name')
 AND p.brand IS json_extract(doc,'$.brand') AND p.variant IS json_extract(doc,'$.variant')
 AND p.ingredients_json IS json_extract(doc,'$.ingredientsJSON') AND NOT EXISTS(
 SELECT 1 FROM json_each(doc,'$.assets') asset WHERE NOT EXISTS(
 SELECT 1 FROM product_images i JOIN vision_session_images lock ON lock.image_id=i.id
 WHERE i.id=json_extract(asset.value,'$.id') AND i.product_id=p.id AND i.deletion_pending=0
 AND i.content_hash IS json_extract(asset.value,'$.contentHash') AND lock.consultation_id=v.consultation_id)))`,
 args:[...scope.args,JSON.stringify(snapshot)]};
 if(!await checkVisionGuard(db,guard))return {error:409};
 return {guard,summary:{productId:row.product_id,productRevision:row.revision,identityStatus:'human_confirmed_catalog_verified',
  imageCount:images.length,labelTextWasExtracted:typeof reported.ocrText==='string'&&!!reported.ocrText.trim(),
  barcodeMatchesCatalog:typeof row.barcode==='string'&&row.barcode===reported.identity?.barcode,
  limitation:'Confirmed identity only. No raw images, OCR text, barcode digits or claims about efficacy or suitability.'}};
}

export function visionAssetScope(ids,consultationId,{acquired=false}={}){
 const clauses=[],args=[];
 for(const imageId of ids){
  if(consultationId&&acquired){
   clauses.push('EXISTS(SELECT 1 FROM vision_session_images WHERE image_id=? AND consultation_id=?)');args.push(imageId,consultationId);
  }else if(consultationId){
   clauses.push("NOT EXISTS(SELECT 1 FROM vision_session_images WHERE image_id=? AND consultation_id IS NOT ?)");args.push(imageId,consultationId);
   // Legacy catalog-only extractions cannot be promoted to session-private.
   clauses.push(`NOT EXISTS(SELECT 1 FROM vision_proposals v, json_each(v.images_json) item
    WHERE v.consultation_id IS NULL AND json_extract(item.value,'$.id')=?)`);args.push(imageId);
  }else{
   clauses.push('NOT EXISTS(SELECT 1 FROM vision_session_images WHERE image_id=?)');args.push(imageId);
  }
 }
 return {sql:clauses.join(' AND '),args};
}
