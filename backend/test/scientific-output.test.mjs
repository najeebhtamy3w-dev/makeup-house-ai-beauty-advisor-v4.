import test from 'node:test';
import assert from 'node:assert/strict';
import {validateScientificOutput as v} from '../src/scientific-output.mjs';
const products=[{id:'p1',revision:1},{id:'p2',revision:1}],evidence=[{id:'e1',productId:'p1',revision:1,claim:'ادعاء'}];
const make=(productId='p1',id='e1')=>JSON.stringify({kind:'advice',answer:'نصيحة',claims:[{text:'ادعاء',productId,evidenceIds:[id]}],limitations:[]});
test('accepts structurally valid linked evidence',()=>assert.ok(v(make(),products,evidence)));
test('rejects fabricated evidence',()=>assert.equal(v(make('p1','fake'),products,evidence),null));
test('rejects cross-product citation',()=>assert.equal(v(make('p2'),products,evidence),null));
test('rejects unverified product',()=>assert.equal(v(make('fake'),products,evidence),null));
test('rejects plain text',()=>assert.equal(v('answer',products,evidence),null));

test('rejects unsupported assertion even with real reference',()=>assert.equal(v(make().replace('ادعاء','يعالج جميع الأمراض'),products,evidence),null));

test('rejects ambiguous duplicate evidence identifiers',()=>assert.equal(v(make(),products,[...evidence,{...evidence[0]}]),null));
test('rejects repeated claims',()=>{const x=JSON.parse(make());x.claims.push(x.claims[0]);assert.equal(v(JSON.stringify(x),products,evidence),null);});

test('citation must belong to the exact selected product revision',()=>{
 assert.equal(v(make(),[{id:'p1',revision:2}],[{...evidence[0],revision:1}]),null);
 assert.ok(v(make(),[{id:'p1',revision:2}],[{...evidence[0],revision:2}]));
 const {revision,...unversioned}=evidence[0];
 assert.equal(v(make(),[{id:'p1',revision:2}],[unversioned]),null);
});
