import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {describe,expect,it} from 'vitest';
import {projectInviteDashboardHistoricalInput} from './helpers/inviteDashboardHistoricalInput';
import {projectMemberSpendingHistoricalInput} from './helpers/memberSpendingHistoricalInput';
const root=resolve(import.meta.dirname,'../..');
const physical=(file:string)=>readFileSync(resolve(root,file),'utf8');
const image=(value:string)=>({
  bytes:Buffer.byteLength(value),
  sha256:createHash('sha256').update(value).digest('hex'),
  gitBlobSha1:createHash('sha1').update('blob '+Buffer.byteLength(value)+'\0').update(value).digest('hex')
});
const proof=JSON.parse(physical('workers-ts/test/fixtures/invite-dashboard-app-proof-predecessors-20261204.json')) as {
  predecessorCommit:string; sources:Array<{file:string;current:ReturnType<typeof image>;predecessor:ReturnType<typeof image>}>;
};
describe('exact invite dashboard and historical Wechat App proof successor (historical only)',()=>{
  it('pins only the twenty-one modified existing source files to the immutable previous release',()=>{
    expect(proof.predecessorCommit).toBe('f6fee2bfa14990bcc33e018f6c864170f7029c0a');
    expect(proof.sources.map(row=>row.file)).toEqual([
      'view/uniapp-ts/scripts/build-artifacts.test.cjs',
      'view/uniapp-ts/scripts/distributor-levels-runtime.test.cjs',
      'view/uniapp-ts/src/api/distributorLevels.ts',
      'view/uniapp-ts/src/composables/useDistributorLevels.ts',
      'view/uniapp-ts/src/config/navigation.ts',
      'view/uniapp-ts/src/pages.json',
      'view/uniapp-ts/src/pages/users/user_distribution_level/index.vue',
      'workers-ts/hosted-test/seckill-qr-delivery.vitest.mjs',
      'workers-ts/src/routes/v2/index.ts',
      'workers-ts/src/services/content/FabRouteRegistry.ts',
      'workers-ts/src/services/content/UserCenterPublicReadService.ts',
      'workers-ts/test/admin-purchased-label-alias.test.ts',
      'workers-ts/test/admin-wechat-app-author-source-binding.test.ts',
      'workers-ts/test/fab-route-reconciliation-source.test.ts',
      'workers-ts/test/helpers/membershipAuditReaderSourceBinding.ts',
      'workers-ts/test/helpers/migrationMergeSourceBinding.ts',
      'workers-ts/test/helpers/providerHistoricalInputs.ts',
      'workers-ts/test/helpers/searchDiscoveryHistoricalInput.cjs',
      'workers-ts/test/helpers/uniPagesReviewInvoiceSourceBinding.ts',
      'workers-ts/test/reviewed-route-tail-source-binding.test.ts',
      'workers-ts/test/search-discovery-source-continuity.test.ts'
    ]);
    expect(projectInviteDashboardHistoricalInput('./'+proof.sources[0]!.file,'unmodified')).toBe('unmodified');
    expect(projectInviteDashboardHistoricalInput('unrelated.ts','untouched')).toBe('untouched');
  });
  it.each(proof.sources)('restores $file exactly and rejects predecessor and corrupted complete images',row=>{
    const physicalCurrent=physical(row.file);
    const current=projectMemberSpendingHistoricalInput(row.file,physicalCurrent);expect(image(current)).toEqual(row.current);
    const prior=projectInviteDashboardHistoricalInput(row.file,physicalCurrent);expect(image(prior)).toEqual(row.predecessor);
    expect(current).not.toBe(prior);
    for(const altered of [prior,physicalCurrent+'\n',physicalCurrent.slice(1),physicalCurrent.replace(/^[\s\S]/u,physicalCurrent[0]==='a'?'b':'a')])
      expect(()=>projectInviteDashboardHistoricalInput(row.file,altered)).toThrow('complete current source differs');
  });
});
