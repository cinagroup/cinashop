import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {describe,expect,it} from 'vitest';
import {projectAdminSeckillWechatMemberClauseHistoricalInput} from './helpers/adminSeckillWechatMemberClauseHistoricalInput';
import {projectAdminIntegralDiscountGrowthRecordsHistoricalInput,projectD295AdminIntegralDiscountGrowthRecordsHistoricalInput} from './helpers/adminIntegralDiscountGrowthRecordsHistoricalInput';
const root=resolve(import.meta.dirname,'../..');
const physical=(file:string)=>readFileSync(resolve(root,file),'utf8');
const image=(value:string)=>({bytes:Buffer.byteLength(value),sha256:createHash('sha256').update(value).digest('hex'),gitBlobSha1:createHash('sha1').update('blob '+Buffer.byteLength(value)+'\0').update(value).digest('hex')});
const proof=JSON.parse(physical('workers-ts/test/fixtures/admin-integral-discount-growth-records-predecessors-20261206.json')) as {predecessorCommit:string;sources:Array<{file:string;current:ReturnType<typeof image>;predecessor:ReturnType<typeof image>}>};
describe('exact Admin integral discount and growth records successor (historical inputs only)',()=>{
  it('pins only the 41 modified existing sources to the immutable exact previous release',()=>{
    expect(proof.predecessorCommit).toBe('6a9669b9269eed08f9d6ccef572161ee3ec28ad1');
    expect(proof.sources.map(row=>row.file)).toEqual([
      ".github/workflows/worker-seckill-qr-delivery-pg16.yml",
      "view/admin-ts/scripts/admin-navigation-runtime.test.cjs",
      "view/admin-ts/src/router/index.ts",
      "view/uniapp-ts/scripts/account-settings-runtime.test.cjs",
      "view/uniapp-ts/scripts/growth-records-runtime.test.cjs",
      "view/uniapp-ts/scripts/invite-friend-runtime.test.cjs",
      "view/uniapp-ts/scripts/legacy-wallet-bill-entry-runtime.test.cjs",
      "view/uniapp-ts/scripts/member-spending-runtime.test.cjs",
      "view/uniapp-ts/scripts/merchant-orders-runtime.test.cjs",
      "view/uniapp-ts/scripts/order-notice-reference-runtime.test.cjs",
      "view/uniapp-ts/scripts/refund-notice-reference-runtime.test.cjs",
      "view/uniapp-ts/scripts/wallet-overview-runtime.test.cjs",
      "view/uniapp-ts/src/config/navigation.ts",
      "view/uniapp-ts/src/pages.json",
      "workers-ts/hosted-test/seckill-qr-delivery.vitest.mjs",
      "workers-ts/src/routes/adminapi.ts",
      "workers-ts/src/services/admin/AdminPermissionService.ts",
      "workers-ts/src/services/content/FabRouteRegistry.ts",
      "workers-ts/test/account-settings-route-continuity.test.ts",
      "workers-ts/test/admin-cms-user-read-admin-audit.test.ts",
      "workers-ts/test/admin-form-settings-logout-admin-audit.test.ts",
      "workers-ts/test/admin-purchased-label-alias.test.ts",
      "workers-ts/test/admin-shipping-wallet-bill-admin-audit.test.ts",
      "workers-ts/test/admin-shipping-wallet-bill-source-continuity.test.ts",
      "workers-ts/test/admin-staff-source-binding.test.ts",
      "workers-ts/test/admin-store-source-binding.test.ts",
      "workers-ts/test/helpers/adminShippingWalletBillAdminAudit.ts",
      "workers-ts/test/helpers/adminShippingWalletBillHistoricalInput.cjs",
      "workers-ts/test/helpers/adminShippingWalletBillHistoricalInput.ts",
      "workers-ts/test/helpers/walletBillRouteBinding.ts",
      "workers-ts/test/invite-dashboard-route-continuity.test.ts",
      "workers-ts/test/member-spending-route-continuity.test.ts",
      "workers-ts/test/message-center-source-binding.test.ts",
      "workers-ts/test/opening-ad-public-contract-continuity.test.ts",
      "workers-ts/test/order-notice-route-continuity.test.ts",
      "workers-ts/test/product-community-route-continuity.test.ts",
      "workers-ts/test/refund-reference-route-continuity.test.ts",
      "workers-ts/test/reviewed-route-tail-source-binding.test.ts",
      "workers-ts/test/standalone-frontend-parity-historical-routes.test.ts",
      "workers-ts/test/wallet-bill-route-continuity.test.ts",
      "workers-ts/test/wallet-route-continuity.test.ts",
    ]);
    expect(projectAdminIntegralDiscountGrowthRecordsHistoricalInput('./'+proof.sources[0]!.file,'unmodified')).toBe('unmodified');
    expect(projectAdminIntegralDiscountGrowthRecordsHistoricalInput('unrelated.ts','untouched')).toBe('untouched');
  });
  it.each(proof.sources)('restores $file exactly and rejects predecessor and corrupted complete images',row=>{
    const actual=projectAdminSeckillWechatMemberClauseHistoricalInput(row.file,physical(row.file));expect(image(actual)).toEqual(row.current);
    const before=projectD295AdminIntegralDiscountGrowthRecordsHistoricalInput(row.file,actual);expect(image(before)).toEqual(row.predecessor);
    expect(actual).not.toBe(before);
    for(const invalid of [before,actual+'\n',actual.slice(1),actual.replace(/^[\s\S]/u,actual[0]==='a'?'b':'a')])
      expect(()=>projectD295AdminIntegralDiscountGrowthRecordsHistoricalInput(row.file,invalid)).toThrow('complete current source differs');
  });
});
