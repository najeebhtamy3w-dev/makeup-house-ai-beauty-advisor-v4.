export async function checkCompatibility(db,records){
 const ids=[...new Set(records.map(r=>r.id))].sort().slice(0,50);
 if(ids.length<2)return {status:'insufficient_identity',precautions:[]};
 const marks=ids.map(()=>'?').join(',');
 const rows=await db.prepare("SELECT ingredient_a,ingredient_b,precaution,source_url FROM ingredient_interactions WHERE review_status='verified' AND ingredient_a IN ("+marks+") AND ingredient_b IN ("+marks+") LIMIT 100").bind(...ids,...ids).all();
 const precautions=rows.results.filter(r=>{try{const u=new URL(r.source_url);return u.protocol==='https:'&&!u.username&&!u.password;}catch{return false;}});
 return {status:precautions.length?'precautions_found':'no_verified_rule_found',precautions,limitation:'Absence of a rule does not establish safety or compatibility; concentration, formulation and individual sensitivity matter.'};
}
