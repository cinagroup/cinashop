import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {describe,expect,it} from 'vitest';
import {projectD302AdminRefundReasonPointsLedgerEntryHistoricalInput} from './helpers/adminRefundReasonPointsLedgerEntryHistoricalInput';
import {projectAdminPickupFeatureGateSignRecordsEntryHistoricalInput} from './helpers/adminPickupFeatureGateSignRecordsEntryHistoricalInput';
const root=resolve(import.meta.dirname,'../..');
const physical=(file:string)=>readFileSync(resolve(root,file),'utf8');
const image=(value:string)=>({bytes:Buffer.byteLength(value),sha256:createHash('sha256').update(value).digest('hex'),gitBlobSha1:createHash('sha1').update('blob '+Buffer.byteLength(value)+'\0').update(value).digest('hex')});
const proof=JSON.parse(physical('workers-ts/test/fixtures/admin-refund-reason-points-ledger-entry-predecessors-20261206.json')) as {predecessorCommit:string;sources:Array<{file:string;current:ReturnType<typeof image>;predecessor:ReturnType<typeof image>}>};
describe('exact Admin refund reason and points ledger entry successor (historical inputs only)',()=>{
  it('pins only the 50 modified existing sources to the immutable exact previous release',()=>{
    expect(proof.predecessorCommit).toBe('da46e90af450c5c71f8ce74ccce140a1411642ae');
    expect(proof.sources.map(row=>row.file)).toEqual([
      "view/uniapp-ts/scripts/account-settings-runtime.test.cjs",
      "view/uniapp-ts/scripts/invite-friend-runtime.test.cjs",
      "view/uniapp-ts/scripts/legacy-agent-explanation-entry-runtime.test.cjs",
      "view/uniapp-ts/scripts/legacy-agreement-index-entry-runtime.test.cjs",
      "view/uniapp-ts/scripts/legacy-growth-records-entry-runtime.test.cjs",
      "view/uniapp-ts/scripts/legacy-legal-content-entry-runtime.test.cjs",
      "view/uniapp-ts/scripts/legacy-member-clause-entry-runtime.test.cjs",
      "view/uniapp-ts/scripts/legacy-paid-membership-rights-entry-runtime.test.cjs",
      "view/uniapp-ts/scripts/legacy-spending-records-entry-runtime.test.cjs",
      "view/uniapp-ts/scripts/legacy-wallet-bill-entry-runtime.test.cjs",
      "view/uniapp-ts/scripts/member-spending-runtime.test.cjs",
      "view/uniapp-ts/scripts/merchant-orders-runtime.test.cjs",
      "view/uniapp-ts/scripts/order-notice-reference-runtime.test.cjs",
      "view/uniapp-ts/scripts/points-centre-runtime.test.cjs",
      "view/uniapp-ts/scripts/refund-notice-reference-runtime.test.cjs",
      "view/uniapp-ts/scripts/wallet-overview-runtime.test.cjs",
      "view/uniapp-ts/src/config/navigation.ts",
      "view/uniapp-ts/src/pages.json",
      "workers-ts/hosted-test/seckill-qr-delivery.vitest.mjs",
      "workers-ts/src/routes/adminapi.ts",
      "workers-ts/src/services/content/FabRouteRegistry.ts",
      "workers-ts/test/account-settings-route-continuity.test.ts",
      "workers-ts/test/admin-cms-user-read-admin-audit.test.ts",
      "workers-ts/test/admin-geographic-paid-membership-rights-entry-admin-audit.test.ts",
      "workers-ts/test/admin-geographic-paid-membership-rights-entry-source-continuity.test.ts",
      "workers-ts/test/admin-purchased-label-alias.test.ts",
      "workers-ts/test/admin-staff-source-binding.test.ts",
      "workers-ts/test/admin-store-source-binding.test.ts",
      "workers-ts/test/agent-explanation-entry-route-continuity.test.ts",
      "workers-ts/test/agreement-index-entry-route-continuity.test.ts",
      "workers-ts/test/growth-entry-route-continuity.test.ts",
      "workers-ts/test/helpers/adminGeographicPaidMembershipRightsEntryAdminAudit.ts",
      "workers-ts/test/helpers/adminGeographicPaidMembershipRightsEntryHistoricalInput.cjs",
      "workers-ts/test/helpers/adminGeographicPaidMembershipRightsEntryHistoricalInput.ts",
      "workers-ts/test/helpers/paidMembershipRightsEntryRouteBinding.ts",
      "workers-ts/test/invite-dashboard-route-continuity.test.ts",
      "workers-ts/test/legal-content-entry-route-continuity.test.ts",
      "workers-ts/test/member-clause-entry-route-continuity.test.ts",
      "workers-ts/test/member-spending-route-continuity.test.ts",
      "workers-ts/test/message-center-source-binding.test.ts",
      "workers-ts/test/opening-ad-public-contract-continuity.test.ts",
      "workers-ts/test/order-notice-route-continuity.test.ts",
      "workers-ts/test/paid-membership-rights-entry-route-continuity.test.ts",
      "workers-ts/test/product-community-route-continuity.test.ts",
      "workers-ts/test/refund-reference-route-continuity.test.ts",
      "workers-ts/test/reviewed-route-tail-source-binding.test.ts",
      "workers-ts/test/spending-records-entry-route-continuity.test.ts",
      "workers-ts/test/standalone-frontend-parity-historical-routes.test.ts",
      "workers-ts/test/wallet-bill-route-continuity.test.ts",
      "workers-ts/test/wallet-route-continuity.test.ts",
    ]);
    expect(projectD302AdminRefundReasonPointsLedgerEntryHistoricalInput('./'+proof.sources[0]!.file,'unmodified')).toBe('unmodified');
    expect(projectD302AdminRefundReasonPointsLedgerEntryHistoricalInput('unrelated.ts','untouched')).toBe('untouched');
  });
  it.each(proof.sources)('restores $file exactly and rejects predecessor and corrupted complete images',row=>{
    const actual=projectAdminPickupFeatureGateSignRecordsEntryHistoricalInput(row.file,physical(row.file));expect(image(actual)).toEqual(row.current);
    const before=projectD302AdminRefundReasonPointsLedgerEntryHistoricalInput(row.file,actual);expect(image(before)).toEqual(row.predecessor);
    expect(actual).not.toBe(before);
    for(const invalid of [before,actual+'\n',actual.slice(1),actual.replace(/^[\s\S]/u,actual[0]==='a'?'b':'a')])
      expect(()=>projectD302AdminRefundReasonPointsLedgerEntryHistoricalInput(row.file,invalid)).toThrow('complete current source differs');
  });
});
