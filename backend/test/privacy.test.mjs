import test from 'node:test';
import assert from 'node:assert/strict';
import {redactContact} from '../src/privacy.mjs';
test('redacts email and phone',()=>assert.equal(redactContact('a@example.com +967 777 123 456'),'[email removed] [number removed]'));
test('redacts Arabic digits',()=>assert.equal(redactContact('رقمي ٧٧٧١٢٣٤٥٦'),'رقمي [number removed]'));
test('preserves cosmetic concentration',()=>assert.equal(redactContact('ريتينول 0.5%'),'ريتينول 0.5%'));
