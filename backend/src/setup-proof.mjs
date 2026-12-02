import {previewOwnerSetup} from './preview-owner-setup.mjs';
import {tokenHash} from './sessions.mjs';
import {safeEqual} from './password-crypto.mjs';
export function previewSetupAvailable(url,now=Date.now(),proof=previewOwnerSetup){return url.protocol==='https:'&&url.hostname===proof.audience&&Number.isSafeInteger(proof.expiresAt)&&now<proof.expiresAt&&/^[a-f0-9]{64}$/.test(proof.sha256);}
export async function verifyPreviewSetupCode(code,url,now=Date.now(),proof=previewOwnerSetup){return typeof code==='string'&&/^[a-f0-9]{64}$/.test(code)&&previewSetupAvailable(url,now,proof)&&safeEqual(await tokenHash(code),proof.sha256);}
