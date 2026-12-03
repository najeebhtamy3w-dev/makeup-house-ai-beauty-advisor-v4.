// Offline review workbench. Does not use wrangler, HTTP, secrets, or a live DB.
import {closeSync,openSync,readFileSync,unlinkSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {sqliteFixture} from '../test-support/sqlite.mjs';
import {stageKnowledgePack} from '../src/knowledge-pack.mjs';

const [manifest,output,...extra]=process.argv.slice(2);
if(!manifest||!output||extra.length||!output.endsWith('.sqlite'))throw Error('Usage: node backend/scripts/stage-local-knowledge-pack.mjs MANIFEST NEW_LOCAL_QUEUE.sqlite');
const input=readFileSync(manifest);
if(input.length>131072)throw Error('Manifest exceeds limit');
const pack=JSON.parse(input.toString('utf8'));
const path=resolve(output);
// Create a private NEW file only. Never overwrite any existing database.
closeSync(openSync(path,'wx',0o600));
let fixture;
try{
 fixture=sqliteFixture({filename:path});
 const report=await stageKnowledgePack(fixture.DB,pack);
 const sha256=createHash('sha256').update(input).digest('hex');
 console.log(JSON.stringify({...report,manifestSha256:sha256},null,2));
}catch(error){
 fixture?.sqlite.close();fixture=null;
 unlinkSync(path);
 throw error;
}finally{fixture?.sqlite.close();}
