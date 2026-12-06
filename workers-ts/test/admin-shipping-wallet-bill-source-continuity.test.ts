import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {describe,expect,it} from 'vitest';
import {projectAdminIntegralDiscountGrowthRecordsHistoricalInput} from './helpers/adminIntegralDiscountGrowthRecordsHistoricalInput';
import {projectAdminShippingWalletBillHistoricalInput,projectD294AdminShippingWalletBillHistoricalInput} from './helpers/adminShippingWalletBillHistoricalInput';
const root=resolve(import.meta.dirname,'../..');
const physical=(file:string)=>readFileSync(resolve(root,file),'utf8');
const image=(value:string)=>({bytes:Buffer.byteLength(value),sha256:createHash('sha256').update(value).digest('hex'),gitBlobSha1:createHash('sha1').update('blob '+Buffer.byteLength(value)+'\0').update(value).digest('hex')});
const proof=JSON.parse(physical('workers-ts/test/fixtures/admin-shipping-wallet-bill-predecessors-20261206.json')) as {predecessorCommit:string;sources:Array<{file:string;current:ReturnType<typeof image>;predecessor:ReturnType<typeof image>}>};
describe('exact Admin shipping and wallet bill successor (historical inputs only)',()=>{
  it('pins only the 39 modified existing sources to the immutable exact previous release',()=>{
    expect(proof.predecessorCommit).toBe('c2adae78f2cfb15b86d24936ebefb3730eea7276');
    expect(proof.sources.map(row=>row.file)).toEqual([
      ".github/workflows/worker-seckill-qr-delivery-pg16.yml",
      "view/admin-ts/scripts/admin-navigation-runtime.test.cjs",
      "view/admin-ts/src/router/index.ts",
      "view/uniapp-ts/scripts/account-settings-runtime.test.cjs",
      "view/uniapp-ts/scripts/diy-state-widgets-runtime.test.cjs",
      "view/uniapp-ts/scripts/invite-friend-runtime.test.cjs",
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
      "workers-ts/test/admin-decorative-order-notice-admin-audit.test.ts",
      "workers-ts/test/admin-decorative-order-notice-source-continuity.test.ts",
      "workers-ts/test/admin-form-settings-logout-admin-audit.test.ts",
      "workers-ts/test/admin-purchased-label-alias.test.ts",
      "workers-ts/test/admin-staff-source-binding.test.ts",
      "workers-ts/test/admin-store-source-binding.test.ts",
      "workers-ts/test/helpers/adminDecorativeOrderNoticeAdminAudit.ts",
      "workers-ts/test/helpers/adminDecorativeOrderNoticeHistoricalInput.cjs",
      "workers-ts/test/helpers/adminDecorativeOrderNoticeHistoricalInput.ts",
      "workers-ts/test/helpers/orderNoticeRouteBinding.ts",
      "workers-ts/test/invite-dashboard-route-continuity.test.ts",
      "workers-ts/test/member-spending-route-continuity.test.ts",
      "workers-ts/test/message-center-source-binding.test.ts",
      "workers-ts/test/opening-ad-public-contract-continuity.test.ts",
      "workers-ts/test/order-notice-route-continuity.test.ts",
      "workers-ts/test/product-community-route-continuity.test.ts",
      "workers-ts/test/refund-reference-route-continuity.test.ts",
      "workers-ts/test/reviewed-route-tail-source-binding.test.ts",
      "workers-ts/test/standalone-frontend-parity-historical-routes.test.ts",
      "workers-ts/test/wallet-route-continuity.test.ts",
    ]);
    expect(projectAdminShippingWalletBillHistoricalInput('./'+proof.sources[0]!.file,'unmodified')).toBe('unmodified');
    expect(projectAdminShippingWalletBillHistoricalInput('unrelated.ts','untouched')).toBe('untouched');
  });
  it.each(proof.sources)('restores $file exactly and rejects predecessor and corrupted complete images',row=>{
    const actual=projectAdminIntegralDiscountGrowthRecordsHistoricalInput(row.file,physical(row.file));expect(image(actual)).toEqual(row.current);
    const before=projectD294AdminShippingWalletBillHistoricalInput(row.file,actual);expect(image(before)).toEqual(row.predecessor);
    expect(actual).not.toBe(before);
    for(const invalid of [before,actual+'\n',actual.slice(1),actual.replace(/^[\s\S]/u,actual[0]==='a'?'b':'a')])
      expect(()=>projectD294AdminShippingWalletBillHistoricalInput(row.file,invalid)).toThrow('complete current source differs');
  });
});
