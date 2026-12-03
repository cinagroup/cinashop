import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { projectBusinessDisplayHistoricalInput, projectIntegralCouponWorkHistoricalInput, projectPresaleBusinessHistoricalInput } from './helpers/providerHistoricalInputs';
import { projectKefuProofReaderPredecessor } from './helpers/kefuProofReaderSourceBinding';
const root = resolve(import.meta.dirname, '../..');
const physical = (file:string) => readFileSync(resolve(root,file),'utf8');
const image = (value:string) => ({ bytes:Buffer.byteLength(value),
  sha256:createHash('sha256').update(value).digest('hex'),
  gitBlobSha1:createHash('sha1').update('blob '+Buffer.byteLength(value)+'\0').update(value).digest('hex') });
const proof = JSON.parse(physical('workers-ts/test/fixtures/business-display-predecessors-20261203.json')) as {
  predecessorCommit:string; sources:Array<{file:string;current:ReturnType<typeof image>;predecessor:ReturnType<typeof image>}>
};
describe('December 3 business display exact predecessor views (not current runtime)', () => {
  it('binds the reviewed source set to d92b307a without accepting aliases', () => {
    expect(proof.predecessorCommit).toBe('d92b307ae648de7869777d991c2cb969807ef196');
    expect(proof.sources.map(row=>row.file)).toEqual([
      'workers-ts/src/services/order/StoreOrderRefundService.ts','workers-ts/src/services/order/WalletOrderMoneyHistory.ts',
      'workers-ts/src/services/work/EnterpriseWechatCatalogService.ts','workers-ts/test/activity-list-compatibility.test.ts',
      'view/common/bargainPurchase.ts','view/pc-ts/src/pages/activity/Bargain.vue','view/uniapp-ts/src/pages/activity/index.vue',
      'view/uniapp-ts/scripts/bargain-runtime.test.cjs','view/uniapp-ts/src/pages/activity/lottery.vue','view/uniapp-ts/src/api/lottery.ts'
    ]);
    expect(projectBusinessDisplayHistoricalInput('unrelated.ts','untouched')).toBe('untouched');
    expect(projectBusinessDisplayHistoricalInput('./'+proof.sources[0].file,'untouched')).toBe('untouched');
  });
  it.each(proof.sources)('restores the complete reviewed $file bytes and rejects other current images', row => {
    const current = projectPresaleBusinessHistoricalInput(row.file,projectIntegralCouponWorkHistoricalInput(row.file,physical(row.file)));
    expect(image(current)).toEqual(row.current);
    const old = projectBusinessDisplayHistoricalInput(row.file,current);
    expect(image(old)).toEqual(row.predecessor);
    expect(old).not.toBe(current);
    for(const invalid of [old,current+'\n',current.slice(1)]) {
      expect(()=>projectBusinessDisplayHistoricalInput(row.file,invalid)).toThrow('complete current source differs');
    }
  });
  it('binds the shared checkout/refund fixture before the immutable first-order source projection', () => {
    const file = 'workers-ts/test/helpers/pcCheckoutQuoteFixture.ts', current = physical(file);
    expect(image(current).sha256).toBe('156e7cf34c68f1e5e3a92c025e13e8f653d42acf984b68f448cc1ef6b1c704df');
    const old = projectKefuProofReaderPredecessor(file,current);
    expect(image(old).sha256).toBe('c2fc49e4faaaeb0b63f6c8da15b5422ab457243f09959d79347eeab41a0e9ccb');
    expect(()=>projectKefuProofReaderPredecessor(file,old)).toThrow('complete current source differs');
  });
});
