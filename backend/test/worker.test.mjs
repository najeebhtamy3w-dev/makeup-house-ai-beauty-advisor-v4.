import test from 'node:test';import assert from 'node:assert/strict';import worker from '../src/worker.mjs';
test('health public',async()=>assert.equal((await worker.fetch(new Request('https://test/health'),{})).status,200));
test('protected routes reject anonymous',async()=>assert.equal((await worker.fetch(new Request('https://test/v1/products?q=a'),{})).status,401));
test('malformed bearer rejected',async()=>assert.equal((await worker.fetch(new Request('https://test/v1/outbox',{headers:{Authorization:'Bearer abc'}}),{})).status,401));
