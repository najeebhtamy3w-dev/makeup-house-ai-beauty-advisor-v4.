import test from 'node:test';
import assert from 'node:assert/strict';
import {whatsappLink,nextOutboxStatus} from '../src/whatsapp.mjs';
test('direct recipient and encoded Arabic text',()=>assert.equal(whatsappLink('+967712345678','مرحبا'), 'https://wa.me/967712345678?text='+encodeURIComponent('مرحبا')));
test('reject malformed recipient',()=>assert.throws(()=>whatsappLink('123','hello')));
test('opening is not sending',()=>assert.equal(nextOutboxStatus('approved','open','manager',true),'opened'));
test('explicit confirmation',()=>assert.equal(nextOutboxStatus('opened','confirmSent','manager',true),'sent_confirmed'));
test('employee cannot send',()=>assert.throws(()=>nextOutboxStatus('approved','open','employee',true)));
test('consent required',()=>assert.throws(()=>nextOutboxStatus('approved','open','manager',false)));
