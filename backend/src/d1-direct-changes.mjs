// D1 meta.changes includes trigger writes (sqlite3_total_changes). Business
// guards need the direct statement count, sampled on the SAME batch/connection.
const RAW=Symbol('rawD1Statement'),SQL=Symbol('d1StatementSql'),NORMALIZED=Symbol('directChangesDatabase');
const mutation=sql=>/^\s*(?:INSERT|UPDATE|DELETE|REPLACE)\b/i.test(sql);
export function withDirectChanges(db){
 if(!db||db[NORMALIZED])return db;
 const unwrap=statement=>{if(!statement?.[RAW])throw Error('Unrecognized D1 prepared statement');return statement[RAW];};
 async function batch(statements){
 if(!Array.isArray(statements)||!statements.length)return [];
 if(typeof db.batch!=='function')throw Error('D1 batch contract unavailable');
 const expanded=[];for(const statement of statements){expanded.push(unwrap(statement));expanded.push(db.prepare('SELECT changes() AS direct_changes'));}
 const results=await db.batch(expanded);if(!Array.isArray(results)||results.length!==expanded.length)throw Error('D1 direct change count unavailable');
 return statements.map((statement,index)=>{
 const result=results[index*2],count=results[index*2+1]?.results?.[0]?.direct_changes;
 if(result?.success===false||!Number.isSafeInteger(count)||count<0)throw Error('D1 direct change count unavailable');
 return {...result,meta:{...result.meta,...(mutation(statement[SQL])?{changes:count}:{})}};
 });
 }
 function wrap(raw,sql){return {[RAW]:raw,[SQL]:sql,bind(...args){return wrap(raw.bind(...args),sql);},first(...args){return raw.first(...args);},all(...args){return raw.all(...args);},raw(...args){return raw.raw(...args);},async run(){return (await batch([wrap(raw,sql)]))[0];}};}
 const wrapped={[NORMALIZED]:true,prepare(sql){if(typeof sql!=='string')throw Error('Invalid prepared statement');return wrap(db.prepare(sql),sql);},batch};
 for(const method of ['exec','dump','getBookmark'])if(typeof db[method]==='function')wrapped[method]=(...args)=>db[method](...args);
 if(typeof db.withSession==='function')wrapped.withSession=(...args)=>withDirectChanges(db.withSession(...args));
 return wrapped;
}
