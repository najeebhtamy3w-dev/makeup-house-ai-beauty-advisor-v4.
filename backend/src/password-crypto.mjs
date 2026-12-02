import {scrypt,timingSafeEqual} from 'node:crypto';
import {tokenHash} from './sessions.mjs';
export const PASSWORD_ALGORITHM='scrypt-v1';
let active=0;
export function normalizeUsername(value){
 if(typeof value!=='string')return null;
 const normalized=value.normalize('NFKC').toLowerCase();
 return /^[\p{L}\p{N}_.-]{3,64}$/u.test(normalized)?normalized:null;
}
export function validPassword(value){return typeof value==='string'&&value.length>=12&&value.length<=128&&!!value.trim()&&new TextEncoder().encode(value).length<=512;}
export function randomHex(bytes=32){return Array.from(crypto.getRandomValues(new Uint8Array(bytes)),v=>v.toString(16).padStart(2,'0')).join('');}
async function derive(password,salt){
 if(active>=2)throw Error('AUTH_KDF_BUSY');
 active++;
 try{return await new Promise((resolve,reject)=>scrypt(password,salt,64,{N:32768,r:8,p:3,maxmem:64*1024*1024},(error,key)=>error?reject(error):resolve(new Uint8Array(key))));}
 finally{active--;}
}
const hex=bytes=>Array.from(bytes,v=>v.toString(16).padStart(2,'0')).join('');
export async function hashPassword(password){
 if(!validPassword(password))throw Error('Invalid password');
 const salt=randomHex(24);return {password_hash:hex(await derive(password,salt)),password_salt:salt,algorithm:PASSWORD_ALGORITHM};
}
export async function verifyPassword(password,record){
 const valid=record?.algorithm===PASSWORD_ALGORITHM&&/^[a-f0-9]{48}$/.test(record.password_salt)&&/^[a-f0-9]{128}$/.test(record.password_hash);
 const actual=await derive(password,valid?record.password_salt:'0'.repeat(48));
 const expected=valid?Uint8Array.from(record.password_hash.match(/../g),v=>parseInt(v,16)):new Uint8Array(64);
 return timingSafeEqual(actual,expected)&&valid;
}
export async function recoveryHash(code){return tokenHash('mh-recovery-v1:'+code.toLowerCase());}
export function safeEqual(a,b){if(typeof a!=='string'||typeof b!=='string'||a.length!==b.length)return false;let diff=0;for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);return diff===0;}
