import {inspectPreviewStorage} from './preview-storage-inspect.mjs';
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

const storage=await inspectPreviewStorage();
await writeFile(new URL('../src/preview-storage-build-state.mjs',import.meta.url),'// Protected Preview storage metadata; contains no credentials or object contents.\nexport const previewStorageBuildState='+JSON.stringify(storage)+';\n');
console.log(JSON.stringify({component:'preview-storage-inspection',status:storage.status,candidateCount:storage.previewBucketCandidates?.length??0,writeAttempted:false}));
