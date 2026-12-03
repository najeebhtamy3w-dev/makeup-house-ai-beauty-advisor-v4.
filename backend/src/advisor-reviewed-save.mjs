import {customerCloudSnapshot,customerCloudWriteCondition} from './customer-authorization.mjs';
import {captureScientificEpoch,scientificEpochWriteCondition} from './scientific-epoch.mjs';
export async function advisorReviewedSaveGuard(db,staff,customerId,consultationId,steps){
 if(!/^[A-Za-z0-9_-]{1,80}$/.test(consultationId))return {error:400};
 const snapshot=await customerCloudSnapshot(db,staff,customerId);if(snapshot.error)return snapshot;
 const row=await db.prepare('SELECT product_ids_json FROM consultations WHERE id=? AND customer_id=? AND staff_id=?').bind(consultationId,customerId,staff.id).first();
 if(!row)return {error:404};
 let selected;try{selected=JSON.parse(row.product_ids_json);}catch{return {error:409};}
 if(!Array.isArray(selected)||selected.length>5||!steps.every(step=>selected.includes(step.productId)))return {error:409};
 const epoch=await captureScientificEpoch(db);
 if(epoch.error)return epoch;
 const cloud=customerCloudWriteCondition(staff,customerId,snapshot),science=scientificEpochWriteCondition(epoch);
 if(!cloud||!science)return {error:503};
 return {sql:'EXISTS(SELECT 1 FROM consultations WHERE id=? AND customer_id=? AND staff_id=? AND product_ids_json IS ?) AND '+cloud.sql+' AND '+science.sql,
  args:[consultationId,customerId,staff.id,row.product_ids_json,...cloud.args,...science.args]};
}
