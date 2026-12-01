import test from 'node:test';import assert from 'node:assert/strict';import {validateCustomer,handleCustomers} from '../src/customers.mjs';
const valid={name:'Test',phone:'+967123456789',contactConsent:false,profile:{skin_type:'dry'}};
test('consent is explicit and false preserved',()=>{assert.equal(validateCustomer(valid).consent,0);assert.equal(validateCustomer({...valid,contactConsent:undefined}),null);});
test('unexpected personal fields rejected',()=>assert.equal(validateCustomer({...valid,profile:{medical_history:'x'}}),null));
test('financial fields rejected',()=>assert.equal(validateCustomer({...valid,cost:1}),null));
test('employee cannot access customer contacts',async()=>{const url=new URL('https://example.org/v1/customers/a');assert.equal((await handleCustomers(new Request(url),{}, {role:'employee'},url)).status,403);});
