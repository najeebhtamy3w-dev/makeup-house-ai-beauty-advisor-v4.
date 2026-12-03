import {withDirectChanges} from '../src/d1-direct-changes.mjs';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
export function sqliteFixture({migrations,filename=':memory:'}={}){
 const sqlite=new DatabaseSync(filename);
 for(const file of migrations??readdirSync(new URL('../migrations/',import.meta.url)).filter(f=>f.endsWith('.sql')).sort())sqlite.exec(readFileSync(new URL('../migrations/'+file,import.meta.url),'utf8'));
 const RawDB={prepare(sql){const statement=sqlite.prepare(sql);const bound=args=>({run:async()=>{const before=Number(sqlite.prepare('SELECT total_changes() n').get().n);let results;if(/^\s*(?:SELECT|PRAGMA|EXPLAIN)\b/i.test(sql))results=statement.all(...args);else statement.run(...args);const after=Number(sqlite.prepare('SELECT total_changes() n').get().n);return {success:true,meta:{changes:after-before},...(results?{results}:{})};},first:async()=>statement.get(...args)??null,all:async()=>({results:statement.all(...args)})});return {...bound([]),bind(...args){return bound(args);}};},async batch(statements){sqlite.exec('BEGIN');try{const results=[];for(const statement of statements)results.push(await statement.run());sqlite.exec('COMMIT');return results;}catch(e){sqlite.exec('ROLLBACK');throw e;}}};
 return {sqlite,RawDB,DB:withDirectChanges(RawDB)};
}
