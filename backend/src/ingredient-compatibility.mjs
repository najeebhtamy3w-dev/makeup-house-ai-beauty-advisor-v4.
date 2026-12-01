export async function checkCompatibility(db,records){
 const ids=[...new Set(records.map(r=>r.id))].sort().slice(0,50);
 if(ids.length<2)return {status:'insufficient_identity',precautions:[]};
 const marks=ids.map(()=>'?').join(',');
 const rows=await db.prepare("SELECT ingredient_a,ingredient_b,precaution,source_url FROM ingredient_interactions WHERE review_status='verified' AND ingredient_a IN ("+marks+") AND ingredient_b IN ("+marks+") LIMIT 101").bind(...ids,...ids).all();
 const truncated=rows.results.length>100;
 const precautions=rows.results.slice(0,100).filter(r=>{if(!ids.includes(r.ingredient_a)||!ids.includes(r.ingredient_b)||r.ingredient_a===r.ingredient_b||typeof r.precaution!=='string'||!r.precaution.trim())return false;try{const u=new URL(r.source_url);return u.protocol==='https:'&&!u.username&&!u.password;}catch{return false;}});
 return {status:precautions.length?'precautions_found':'no_verified_rule_found',precautions,truncated,limitation:'Absence of a rule does not establish safety or compatibility; concentration, formulation and individual sensitivity matter.'};
}
