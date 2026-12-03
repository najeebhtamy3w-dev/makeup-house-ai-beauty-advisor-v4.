import {migratePreviewFeatures} from './preview-feature-migrate.mjs';
import {writeFile} from 'node:fs/promises';
import {migratePreviewAuthentication} from './preview-auth-migrate.mjs';
const outcome=await migratePreviewAuthentication();
const state={status:outcome.status,reason:outcome.reason,writeAttempted:outcome.writeAttempted,checkpointSaved:outcome.checkpointSaved,...(outcome.commit?{commit:outcome.commit}:{})};
await writeFile(new URL('../src/preview-auth-build-state.mjs',import.meta.url),'// Public deployment diagnostics; contains no secrets or recovery bookmarks.\nexport const previewAuthBuildState='+JSON.stringify(state)+';\n');
// A blocked migration must remain explicit; do not prevent unrelated existing APIs from deploying.
console.log(JSON.stringify({component:'preview-auth-migration',...state}));

const features=await migratePreviewFeatures();
await writeFile(new URL('../src/preview-feature-build-state.mjs',import.meta.url),'// Public deployment diagnostics; no secrets or recovery bookmarks.\nexport const previewFeatureBuildState='+JSON.stringify(features)+';\n');
console.log(JSON.stringify(features));
