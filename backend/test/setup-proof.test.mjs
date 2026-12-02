import test from 'node:test';
import assert from 'node:assert/strict';
import {randomHex} from '../src/password-crypto.mjs';
import {tokenHash} from '../src/sessions.mjs';
import {verifyPreviewSetupCode,previewSetupAvailable} from '../src/setup-proof.mjs';
test('one-use setup verifier is audience/expiry scoped and contains no raw capability',async()=>{
 const secret=randomHex(),proof={sha256:await tokenHash(secret),expiresAt:2000,audience:'preview.example.test'},url=new URL('https://preview.example.test/v1/auth/setup');
 assert.ok(await verifyPreviewSetupCode(secret,url,1000,proof));assert.equal(await verifyPreviewSetupCode(randomHex(),url,1000,proof),false);assert.equal(await verifyPreviewSetupCode(secret,new URL('https://production.example.test/v1/auth/setup'),1000,proof),false);assert.equal(await verifyPreviewSetupCode(secret,new URL('http://preview.example.test/v1/auth/setup'),1000,proof),false);assert.equal(await verifyPreviewSetupCode(secret,url,2000,proof),false);assert.equal(previewSetupAvailable(url,2000,proof),false);assert.ok(!JSON.stringify(proof).includes(secret));
});
