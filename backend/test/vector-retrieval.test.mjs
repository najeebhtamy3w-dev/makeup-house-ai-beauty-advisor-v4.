import test from 'node:test';
import assert from 'node:assert/strict';
import {cosine,rankVectors,fuseRanks} from '../src/vector-retrieval.mjs';
test('cosine ranks direction rather than magnitude',()=>{assert.equal(cosine([1,0],[10,0]),1);assert.equal(cosine([1,0],[0,1]),0);assert.equal(cosine([1,0],[-1,0]),-1);});
test('invalid vectors fail closed',()=>{for(const v of [[0,0],[NaN,1],[1],[Infinity,1],['1',0]])assert.equal(cosine([1,0],v),null);});
test('ranking excludes incompatible models and irrelevant vectors',()=>{assert.deepEqual(rankVectors([1,0],[{id:'a',model:'m',vector:[2,0]},{id:'b',model:'other',vector:[1,0]},{id:'c',model:'m',vector:[0,1]}],{model:'m'}),[{id:'a',score:1}]);});
test('fusion rewards agreement without duplicate inflation',()=>{assert.deepEqual(fuseRanks([['a','a','b'],['b','c']],3),['b','a','c']);});
