import test from 'node:test';
import assert from 'node:assert/strict';
import {detectEvidenceConflicts} from '../src/evidence-conflict.mjs';
const e=(id,direction,overrides={})=>({id,productId:'p1',comparison:{claimKey:'hydration',population:'adult',concentration:'5%',outcome:'hydration score',duration:'4 weeks',direction,...overrides}});
test('opposing matched evidence flagged',()=>assert.equal(detectEvidenceConflicts([e('a','supports'),e('b','opposes')]).length,1));
test('different concentration not treated as direct conflict',()=>assert.deepEqual(detectEvidenceConflicts([e('a','supports'),e('b','opposes',{concentration:'2%'})]),[]));
test('unknown population excluded',()=>assert.deepEqual(detectEvidenceConflicts([e('a','supports',{population:'unknown'}),e('b','opposes',{population:'unknown'})]),[]));
test('inconclusive alone not opposition',()=>assert.deepEqual(detectEvidenceConflicts([e('a','supports'),e('b','inconclusive')]),[]));
