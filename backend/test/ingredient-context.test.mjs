import test from 'node:test';
import assert from 'node:assert/strict';
import {ingredientContext} from '../src/ingredient-context.mjs';
import {handleIngredientAdmin} from '../src/ingredient-admin.mjs';
test('missing ingredients do not require database',async()=>assert.equal((await ingredientContext(null,[{ingredients_json:'invalid'}])).compatibility.status,'insufficient_identity'));
test('employee cannot create ingredient',async()=>assert.equal((await handleIngredientAdmin(new Request('https://example.org/v1/ingredients',{method:'POST'}),{}, {role:'employee'},new URL('https://example.org/v1/ingredients'))).status,403));
