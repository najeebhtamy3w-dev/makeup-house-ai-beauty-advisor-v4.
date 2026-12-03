import {redactContact} from './privacy.mjs';
export async function customerContext(db,staff,id){
 if(id==null)return {profile:null};
 if(staff.role!=='manager')return {error:403};
 if(typeof id!=='string'||!/^[A-Za-z0-9_-]{1,80}$/.test(id))return {error:400};
 const row=await db.prepare('SELECT cosmetic_profile_json, cloud_ai_consent FROM customers WHERE id=?').bind(id).first();
 if(!row)return {error:404};
 if(row.cloud_ai_consent!==1)return {error:403};
 let raw;try{raw=JSON.parse(row.cosmetic_profile_json??'{}');}catch{return {error:503};}
 if(!raw||typeof raw!=='object'||Array.isArray(raw))return {error:503};
 const profile={};
 for(const k of ['skin_type','hair_type','scalp_characteristics','goals','reported_sensitivities','reported_reactions','current_products','preferences']){
 if(raw[k]===undefined)continue;
 if(typeof raw[k]!=='string'||raw[k].length>500)return {error:503};
 profile[k]=redactContact(raw[k]);
 }
 return {profile};
}
