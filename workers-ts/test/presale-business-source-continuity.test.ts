import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { projectCatalogueAddressHistoricalInput, projectIntegralCouponWorkHistoricalInput, projectPresaleBusinessHistoricalInput } from './helpers/providerHistoricalInputs';
import { projectKefuProofReaderPredecessor } from './helpers/kefuProofReaderSourceBinding';
import { projectSearchDiscoveryHistoricalInput } from './helpers/searchDiscoveryHistoricalInput';
import { projectWalletHistoricalInput } from './helpers/walletHistoricalInput';
const root=resolve(import.meta.dirname,'../..');
const physical=(file:string)=>readFileSync(resolve(root,file),'utf8');
const image=(value:string)=>({bytes:Buffer.byteLength(value),sha256:createHash('sha256').update(value).digest('hex'),
  gitBlobSha1:createHash('sha1').update('blob '+Buffer.byteLength(value)+'\0').update(value).digest('hex')});
const proof=JSON.parse(physical('workers-ts/test/fixtures/presale-finance-integral-work-predecessors-20261203.json')) as {
  predecessorCommit:string;sources:Array<{file:string,current:ReturnType<typeof image>,predecessor:ReturnType<typeof image>}>
};
describe('December 3 presale finance integral and work source continuity (historical only)',()=>{
  it('binds the exact reviewed scope to 14b479a6 and refuses aliases',()=>{
    expect(proof.predecessorCommit).toBe('14b479a69fac23d74bc611c7f33846f0333e3dbc');
    expect(proof.sources.map(row=>row.file)).toEqual([
      'workers-ts/src/dao/activity/ActivityDaos.ts','workers-ts/test/activity-list-compatibility.test.ts',
      'workers-ts/test/integral-storefront-compatibility.test.ts','view/uniapp-ts/src/api/activity.ts',
      'view/uniapp-ts/src/pages/user/integral.vue','view/uniapp-ts/scripts/integral-purchase-runtime.test.cjs',
      'workers-ts/src/controllers/api/v1/UserFinanceController.ts','workers-ts/src/services/user/UserFinanceReadService.ts',
      'view/pc-ts/src/api/user.ts','view/pc-ts/src/pages/user/BalanceList.vue','view/uniapp-ts/src/pages/user/balanceLogs.vue',
      'workers-ts/src/services/product/PublicCatalogService.ts','workers-ts/test/presale-sku-catalog-postgres.test.ts',
      'workers-ts/src/services/work/EnterpriseWechatCatalogService.ts','workers-ts/src/controllers/api/v1/AdminEnterpriseWechatController.ts'
    ]);
    expect(projectPresaleBusinessHistoricalInput('./'+proof.sources[0].file,'unaltered')).toBe('unaltered');
    expect(projectPresaleBusinessHistoricalInput('unrelated.ts','unaltered')).toBe('unaltered');
  });
  it.each(proof.sources)('restores exact $file and rejects old/current drift',row=>{
    const current=projectIntegralCouponWorkHistoricalInput(row.file,projectCatalogueAddressHistoricalInput(row.file,projectWalletHistoricalInput(row.file,physical(row.file))));expect(image(current)).toEqual(row.current);
    const former=projectPresaleBusinessHistoricalInput(row.file,current);expect(image(former)).toEqual(row.predecessor);
    expect(former).not.toBe(current);
    for(const invalid of [former,current+'\n',current.slice(1)])expect(()=>projectPresaleBusinessHistoricalInput(row.file,invalid)).toThrow('complete current source differs');
  });
  it('preserves the exact original route snapshot before the old provider/route history layers',()=>{
    const file='workers-ts/src/routes/v1/index.ts',physicalCurrent=physical(file);
    const current=projectSearchDiscoveryHistoricalInput(file,physicalCurrent);
    expect(image(current).sha256).toBe('1a8b67e4f9cbce8ce384635daab6e5e109b20168be22eaddb45f710917e35be9');
    const before=projectKefuProofReaderPredecessor(file,physicalCurrent);
    expect(image(before).sha256).toBe('07a41c821915cf6a9ac8fab3d16f0dc8a55336d08fa7051648b0f145c8b5c1da');
    expect(()=>projectKefuProofReaderPredecessor(file,before)).toThrow('complete current source differs');
  });
});
