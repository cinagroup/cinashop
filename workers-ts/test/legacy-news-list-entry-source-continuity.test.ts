import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {describe,expect,it} from 'vitest';
import {projectD306LegacyNewsListEntryHistoricalInput} from './helpers/legacyNewsListEntryHistoricalInput';
import {projectAdminReadLegacyEntryHistoricalInput} from './helpers/adminReadLegacyEntryHistoricalInput';
const root=resolve(import.meta.dirname,'../..');
const physical=(file:string)=>readFileSync(resolve(root,file),'utf8');
const image=(value:string)=>({bytes:Buffer.byteLength(value),sha256:createHash('sha256').update(value).digest('hex'),gitBlobSha1:createHash('sha1').update('blob '+Buffer.byteLength(value)+'\0').update(value).digest('hex')});
const proof=JSON.parse(physical('workers-ts/test/fixtures/legacy-news-list-entry-predecessors-20261207.json')) as {predecessorCommit:string;sources:Array<{file:string;current:ReturnType<typeof image>;predecessor:ReturnType<typeof image>}>};
describe('exact Legacy news list entry successor (historical inputs only)',()=>{
  it('pins only the 54 modified existing sources to the immutable exact previous release',()=>{
    expect(proof.predecessorCommit).toBe('23bc2e143c2793ae2b85b58a4ca120f24e8ba216');
    expect(proof.sources.map(row=>row.file)).toEqual([
      "view/uniapp-ts/scripts/account-settings-runtime.test.cjs",
      "view/uniapp-ts/scripts/diy-navigation-runtime.test.cjs",
      "view/uniapp-ts/scripts/invite-friend-runtime.test.cjs",
      "view/uniapp-ts/scripts/legacy-agent-explanation-entry-runtime.test.cjs",
      "view/uniapp-ts/scripts/legacy-agreement-index-entry-runtime.test.cjs",
      "view/uniapp-ts/scripts/legacy-commission-rank-entry-runtime.test.cjs",
      "view/uniapp-ts/scripts/legacy-distribution-ledger-entry-runtime.test.cjs",
      "view/uniapp-ts/scripts/legacy-growth-records-entry-runtime.test.cjs",
      "view/uniapp-ts/scripts/legacy-legal-content-entry-runtime.test.cjs",
      "view/uniapp-ts/scripts/legacy-member-clause-entry-runtime.test.cjs",
      "view/uniapp-ts/scripts/legacy-paid-membership-rights-entry-runtime.test.cjs",
      "view/uniapp-ts/scripts/legacy-points-ledger-entry-runtime.test.cjs",
      "view/uniapp-ts/scripts/legacy-promoter-orders-entry-runtime.test.cjs",
      "view/uniapp-ts/scripts/legacy-promoter-people-entry-runtime.test.cjs",
      "view/uniapp-ts/scripts/legacy-promoter-rank-entry-runtime.test.cjs",
      "view/uniapp-ts/scripts/legacy-refund-list-entry-runtime.test.cjs",
      "view/uniapp-ts/scripts/legacy-sign-records-entry-runtime.test.cjs",
      "view/uniapp-ts/scripts/legacy-spending-records-entry-runtime.test.cjs",
      "view/uniapp-ts/scripts/legacy-wallet-bill-entry-runtime.test.cjs",
      "view/uniapp-ts/scripts/member-spending-runtime.test.cjs",
      "view/uniapp-ts/scripts/merchant-orders-runtime.test.cjs",
      "view/uniapp-ts/scripts/order-notice-reference-runtime.test.cjs",
      "view/uniapp-ts/scripts/refund-notice-reference-runtime.test.cjs",
      "view/uniapp-ts/scripts/wallet-overview-runtime.test.cjs",
      "view/uniapp-ts/src/config/navigation.ts",
      "view/uniapp-ts/src/pages.json",
      "workers-ts/src/services/content/FabRouteRegistry.ts",
      "workers-ts/test/account-settings-route-continuity.test.ts",
      "workers-ts/test/admin-purchased-label-alias.test.ts",
      "workers-ts/test/agent-explanation-entry-route-continuity.test.ts",
      "workers-ts/test/agreement-index-entry-route-continuity.test.ts",
      "workers-ts/test/bounded-distribution-report-entry-route-continuity.test.ts",
      "workers-ts/test/growth-entry-route-continuity.test.ts",
      "workers-ts/test/helpers/rankingRefundRecordsEntryHistoricalInput.cjs",
      "workers-ts/test/helpers/rankingRefundRecordsEntryHistoricalInput.ts",
      "workers-ts/test/helpers/rankingRefundRecordsEntryRouteBinding.ts",
      "workers-ts/test/invite-dashboard-route-continuity.test.ts",
      "workers-ts/test/legal-content-entry-route-continuity.test.ts",
      "workers-ts/test/member-clause-entry-route-continuity.test.ts",
      "workers-ts/test/member-spending-route-continuity.test.ts",
      "workers-ts/test/opening-ad-public-contract-continuity.test.ts",
      "workers-ts/test/order-notice-route-continuity.test.ts",
      "workers-ts/test/paid-membership-rights-entry-route-continuity.test.ts",
      "workers-ts/test/points-ledger-entry-route-continuity.test.ts",
      "workers-ts/test/product-community-route-continuity.test.ts",
      "workers-ts/test/ranking-refund-records-entry-route-continuity.test.ts",
      "workers-ts/test/ranking-refund-records-entry-source-continuity.test.ts",
      "workers-ts/test/refund-reference-route-continuity.test.ts",
      "workers-ts/test/reviewed-route-tail-source-binding.test.ts",
      "workers-ts/test/sign-records-entry-route-continuity.test.ts",
      "workers-ts/test/spending-records-entry-route-continuity.test.ts",
      "workers-ts/test/standalone-frontend-parity-historical-routes.test.ts",
      "workers-ts/test/wallet-bill-route-continuity.test.ts",
      "workers-ts/test/wallet-route-continuity.test.ts",
    ]);
    expect(projectD306LegacyNewsListEntryHistoricalInput('./'+proof.sources[0]!.file,'unmodified')).toBe('unmodified');
    expect(projectD306LegacyNewsListEntryHistoricalInput('unrelated.ts','untouched')).toBe('untouched');
  });
  it.each(proof.sources)('restores $file exactly and rejects predecessor and corrupted complete images',row=>{
    const actual=projectAdminReadLegacyEntryHistoricalInput(row.file,physical(row.file));expect(image(actual)).toEqual(row.current);
    const before=projectD306LegacyNewsListEntryHistoricalInput(row.file,actual);expect(image(before)).toEqual(row.predecessor);
    expect(actual).not.toBe(before);
    for(const invalid of [before,actual+'\n',actual.slice(1),actual.replace(/^[\s\S]/u,actual[0]==='a'?'b':'a')])
      expect(()=>projectD306LegacyNewsListEntryHistoricalInput(row.file,invalid)).toThrow('complete current source differs');
  });
});
