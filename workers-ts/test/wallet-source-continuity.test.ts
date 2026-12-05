import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {describe,expect,it} from 'vitest';
import {projectWalletHistoricalInput} from './helpers/walletHistoricalInput';
import {projectOpeningAdHistoricalInput} from './helpers/openingAdHistoricalInput';
const root=resolve(import.meta.dirname,'../..');
const physical=(file:string)=>readFileSync(resolve(root,file),'utf8');
const image=(value:string)=>({
  bytes:Buffer.byteLength(value),
  sha256:createHash('sha256').update(value).digest('hex'),
  gitBlobSha1:createHash('sha1').update('blob '+Buffer.byteLength(value)+'\0').update(value).digest('hex')
});
const proof=JSON.parse(physical('workers-ts/test/fixtures/wallet-app-predecessors-20261204.json')) as {
  predecessorCommit:string; sources:Array<{file:string;current:ReturnType<typeof image>;predecessor:ReturnType<typeof image>}>;
};
describe('exact wallet and historical App source successor (historical only)',()=>{
  it('pins only the 23 modified existing source files to the immutable previous release',()=>{
    expect(proof.predecessorCommit).toBe('926a3c15ddc55634362e909daf7feb57e951d3a3');
    expect(proof.sources.map(row=>row.file)).toEqual([
      'view/uniapp-ts/scripts/build-artifacts.test.cjs',
      'view/uniapp-ts/scripts/diy-state-widgets-runtime.test.cjs',
      'view/uniapp-ts/scripts/invite-friend-runtime.test.cjs',
      'view/uniapp-ts/scripts/member-spending-runtime.test.cjs',
      'view/uniapp-ts/scripts/merchant-orders-runtime.test.cjs',
      'view/uniapp-ts/src/config/navigation.ts',
      'view/uniapp-ts/src/pages.json',
      'view/uniapp-ts/src/pages/user/balanceLogs.vue',
      'workers-ts/hosted-test/seckill-qr-delivery.vitest.mjs',
      'workers-ts/src/routes/v2/index.ts',
      'workers-ts/src/services/content/FabRouteRegistry.ts',
      'workers-ts/src/services/content/UserCenterPublicReadService.ts',
      'workers-ts/test/admin-purchased-label-alias.test.ts',
      'workers-ts/test/admin-wechat-app-author-source-binding.test.ts',
      'workers-ts/test/helpers/memberSpendingHistoricalInput.cjs',
      'workers-ts/test/helpers/memberSpendingRouteBinding.ts',
      'workers-ts/test/helpers/wechatAppAuthorSourceBinding.ts',
      'workers-ts/test/invite-dashboard-route-continuity.test.ts',
      'workers-ts/test/member-balance-summary.test.ts',
      'workers-ts/test/member-spending-route-continuity.test.ts',
      'workers-ts/test/member-spending-source-continuity.test.ts',
      'workers-ts/test/presale-business-source-continuity.test.ts',
      'workers-ts/test/reviewed-route-tail-source-binding.test.ts'
    ]);
    expect(projectWalletHistoricalInput('./'+proof.sources[0]!.file,'unmodified')).toBe('unmodified');
    expect(projectWalletHistoricalInput('unrelated.ts','untouched')).toBe('untouched');
  });
  it.each(proof.sources)('restores $file exactly and rejects predecessor and corrupted complete images',row=>{
    const source=physical(row.file);const current=projectOpeningAdHistoricalInput(row.file,source);expect(image(current)).toEqual(row.current);
    const prior=projectWalletHistoricalInput(row.file,source);expect(image(prior)).toEqual(row.predecessor);
    expect(current).not.toBe(prior);
    for(const altered of [prior,source+'\n',source.slice(1),source.replace(/^[\s\S]/u,source[0]==='a'?'b':'a')])
      expect(()=>projectWalletHistoricalInput(row.file,altered)).toThrow('complete current source differs');
  });
});
