import vue from '../../view/admin-ts/node_modules/@vitejs/plugin-vue/dist/index.mjs';
import {defineConfig} from 'vitest/config';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
/** Source-only Vue host tests require client render, even in Node Vitest. The
 * original production Vite configuration and browser compiler are untouched. */
function clientRendererVue() {
 const plugin=vue(),transform=plugin.transform,load=plugin.load;
 if(typeof transform!=='function'||typeof load!=='function')throw Error('vue_test_transform_unavailable');
 return {...plugin,
  transform(code,id,options){return transform.call(this,code,id,id.includes('.vue')?{...options,ssr:false}:options);},
  load(id,options){return load.call(this,id,id.includes('.vue')?{...options,ssr:false}:options);},
 };
}
export default defineConfig({root,plugins:[clientRendererVue()],cacheDir:'./migration-test/.vite',resolve:{alias:[
 {find:'vitest',replacement:root+'node_modules/vitest/dist/index.js'},
 {find:'@/api',replacement:root+'../view/admin-ts/src/api'},
 {find:'@/types/admin',replacement:root+'../view/admin-ts/src/types/admin.ts'},
 {find:'@/utils/request',replacement:root+'../view/admin-ts/src/utils/request.ts'},
 {find:'@/utils/latestResultGate',replacement:root+'../view/admin-ts/src/utils/latestResultGate.ts'},
 {find:'@/utils/auth',replacement:root+'../view/admin-ts/src/utils/auth.ts'},
 {find:'@/utils/welcomeCrudProtocol',replacement:root+'../view/admin-ts/src/utils/welcomeCrudProtocol.ts'},
 {find:'@/utils/welcomePendingStore',replacement:root+'../view/admin-ts/src/utils/welcomePendingStore.ts'},
 {find:'@/utils/contactActionPendingStore',replacement:root+'../view/admin-ts/src/utils/contactActionPendingStore.ts'},
 {find:'@/utils/contactActionIntent',replacement:root+'../view/admin-ts/src/utils/contactActionIntent.ts'},
 {find:'@/lib/di',replacement:root+'migration-test/test/fixtures/di.ts'},
 {find:'@/services/admin/AdminAuthorityWriteService',replacement:root+'migration-test/test/fixtures/admin-authority.ts'},
 {find:'@/services/admin/AdminPermissionService',replacement:root+'migration-test/test/fixtures/permission.ts'},
 {find:'@/migrations/adminAuthorityOperation',replacement:root+'migration-test/test/fixtures/admin-menu-lock.ts'},
 {find:'@',replacement:root+'src'}
]},test:{environment:'node',include:['migration-test/test/*.test.ts','../view/admin-ts/migration-test/*.test.ts'],maxWorkers:1,fileParallelism:false}});
