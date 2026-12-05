import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {describe,expect,it} from 'vitest';
import {projectMemberSpendingHistoricalInput} from './helpers/memberSpendingHistoricalInput';
import {projectWalletHistoricalInput} from './helpers/walletHistoricalInput';
const root=resolve(import.meta.dirname,'../..');
const physical=(file:string)=>readFileSync(resolve(root,file),'utf8');
const image=(value:string)=>({
  bytes:Buffer.byteLength(value),
  sha256:createHash('sha256').update(value).digest('hex'),
  gitBlobSha1:createHash('sha1').update('blob '+Buffer.byteLength(value)+'\0').update(value).digest('hex')
});
const proof=JSON.parse(physical('workers-ts/test/fixtures/member-spending-app-additions-predecessors-20261204.json')) as {
  predecessorCommit:string; sources:Array<{file:string;current:ReturnType<typeof image>;predecessor:ReturnType<typeof image>}>;
};
describe('exact member spending and App whole addition successor (historical only)',()=>{
  it('pins only the twenty modified existing source files to the immutable previous release',()=>{
    expect(proof.predecessorCommit).toBe('96556f9d28ecef01933aecb9f2f55495693cafb5');
    expect(proof.sources.map(row=>row.file)).toEqual([
      '.github/workflows/worker-seckill-qr-delivery-pg16.yml',
      'view/uniapp-ts/scripts/build-artifacts.test.cjs',
      'view/uniapp-ts/scripts/invite-friend-runtime.test.cjs',
      'view/uniapp-ts/scripts/member-level-recommendations-runtime.test.cjs',
      'view/uniapp-ts/scripts/member-levels-runtime.test.cjs',
      'view/uniapp-ts/scripts/merchant-orders-runtime.test.cjs',
      'view/uniapp-ts/src/config/navigation.ts',
      'view/uniapp-ts/src/pages.json',
      'view/uniapp-ts/src/pages/user/level.vue',
      'workers-ts/hosted-test/seckill-qr-delivery.vitest.mjs',
      'workers-ts/src/routes/v2/index.ts',
      'workers-ts/src/services/content/FabRouteRegistry.ts',
      'workers-ts/test/admin-purchased-label-alias.test.ts',
      'workers-ts/test/admin-wechat-app-author-source-binding.test.ts',
      'workers-ts/test/helpers/inviteDashboardHistoricalInput.cjs',
      'workers-ts/test/helpers/inviteDashboardRouteBinding.ts',
      'workers-ts/test/helpers/uniPagesReviewInvoiceSourceBinding.ts',
      'workers-ts/test/invite-dashboard-route-continuity.test.ts',
      'workers-ts/test/invite-dashboard-source-continuity.test.ts',
      'workers-ts/test/reviewed-route-tail-source-binding.test.ts'
    ]);
    expect(projectMemberSpendingHistoricalInput('./'+proof.sources[0]!.file,'unmodified')).toBe('unmodified');
    expect(projectMemberSpendingHistoricalInput('unrelated.ts','untouched')).toBe('untouched');
  });
  it.each(proof.sources)('restores $file exactly and rejects predecessor and corrupted complete images',row=>{
    const source=physical(row.file);const current=projectWalletHistoricalInput(row.file,source);expect(image(current)).toEqual(row.current);
    const prior=projectMemberSpendingHistoricalInput(row.file,source);expect(image(prior)).toEqual(row.predecessor);
    expect(current).not.toBe(prior);
    for(const altered of [prior,source+'\n',source.slice(1),source.replace(/^[\s\S]/u,source[0]==='a'?'b':'a')])
      expect(()=>projectMemberSpendingHistoricalInput(row.file,altered)).toThrow('complete current source differs');
  });
});
