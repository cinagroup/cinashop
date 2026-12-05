import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {describe,expect,it} from 'vitest';
import {projectAccountSettingsHistoricalInput,projectD290AccountSettingsHistoricalInput} from './helpers/accountSettingsHistoricalInput';
import {projectAdminFormSettingsLogoutHistoricalInput} from './helpers/adminFormSettingsLogoutHistoricalInput';
const root=resolve(import.meta.dirname,'../..');
const physical=(file:string)=>readFileSync(resolve(root,file),'utf8');
const image=(value:string)=>({bytes:Buffer.byteLength(value),sha256:createHash('sha256').update(value).digest('hex'),gitBlobSha1:createHash('sha1').update('blob '+Buffer.byteLength(value)+'\0').update(value).digest('hex')});
const proof=JSON.parse(physical('workers-ts/test/fixtures/account-settings-route-predecessors-20261205.json')) as {predecessorCommit:string;sources:Array<{file:string;current:ReturnType<typeof image>;predecessor:ReturnType<typeof image>}>};
describe('exact account settings successor (historical inputs only)',()=>{
  it('pins only the 21 modified existing sources to the immutable exact previous release',()=>{
    expect(proof.predecessorCommit).toBe('05a6bc2e261b1ac35bdad9e4cb2c5ce3091cd3a5');
    expect(proof.sources.map(row=>row.file)).toEqual([
      "view/uniapp-ts/scripts/customer-profile-runtime.test.cjs",
      "view/uniapp-ts/scripts/invite-friend-runtime.test.cjs",
      "view/uniapp-ts/scripts/member-spending-runtime.test.cjs",
      "view/uniapp-ts/scripts/merchant-orders-runtime.test.cjs",
      "view/uniapp-ts/scripts/wallet-overview-runtime.test.cjs",
      "view/uniapp-ts/src/config/navigation.ts",
      "view/uniapp-ts/src/pages.json",
      "view/uniapp-ts/src/pages/user/index.vue",
      "workers-ts/src/services/content/FabRouteRegistry.ts",
      "workers-ts/test/admin-purchased-label-alias.test.ts",
      "workers-ts/test/helpers/productCommunityCompilerBudgetHistoricalInput.cjs",
      "workers-ts/test/helpers/productCommunityCompilerBudgetHistoricalInput.ts",
      "workers-ts/test/helpers/productCommunityRouteBinding.ts",
      "workers-ts/test/helpers/walletRouteBinding.ts",
      "workers-ts/test/invite-dashboard-route-continuity.test.ts",
      "workers-ts/test/member-spending-route-continuity.test.ts",
      "workers-ts/test/opening-ad-public-contract-continuity.test.ts",
      "workers-ts/test/product-community-compiler-budget-source-continuity.test.ts",
      "workers-ts/test/product-community-route-continuity.test.ts",
      "workers-ts/test/reviewed-route-tail-source-binding.test.ts",
      "workers-ts/test/wallet-route-continuity.test.ts",
    ]);
    expect(projectAccountSettingsHistoricalInput('./'+proof.sources[0]!.file,'unmodified')).toBe('unmodified');
    expect(projectAccountSettingsHistoricalInput('unrelated.ts','untouched')).toBe('untouched');
  });
  it.each(proof.sources)('restores $file exactly and rejects predecessor and corrupted complete images',row=>{
    const actual=projectAdminFormSettingsLogoutHistoricalInput(row.file,physical(row.file));expect(image(actual)).toEqual(row.current);
    const before=projectD290AccountSettingsHistoricalInput(row.file,actual);expect(image(before)).toEqual(row.predecessor);
    expect(actual).not.toBe(before);
    for(const invalid of [before,actual+'\n',actual.slice(1),actual.replace(/^[\s\S]/u,actual[0]==='a'?'b':'a')])
      expect(()=>projectD290AccountSettingsHistoricalInput(row.file,invalid)).toThrow('complete current source differs');
  });
});
