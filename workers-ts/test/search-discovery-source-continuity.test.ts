import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {describe,expect,it} from 'vitest';
import {projectSearchDiscoveryHistoricalInput} from './helpers/searchDiscoveryHistoricalInput';
import {projectInviteDashboardHistoricalInput} from './helpers/inviteDashboardHistoricalInput';
const root=resolve(import.meta.dirname,'../..');
const physical=(file:string)=>readFileSync(resolve(root,file),'utf8');
const image=(value:string)=>({
  bytes:Buffer.byteLength(value),
  sha256:createHash('sha256').update(value).digest('hex'),
  gitBlobSha1:createHash('sha1').update('blob '+Buffer.byteLength(value)+'\0').update(value).digest('hex')
});
const proof=JSON.parse(physical('workers-ts/test/fixtures/search-discovery-staff-proof-predecessors-20261204.json')) as {
  predecessorCommit:string; sources:Array<{file:string;current:ReturnType<typeof image>;predecessor:ReturnType<typeof image>}>;
};
describe('exact search discovery and historical Staff proof successor (historical only)',()=>{
  it('pins only the twenty modified existing source files to the immutable previous release',()=>{
    expect(proof.predecessorCommit).toBe('8b3cf2df9274ddbc72e1060cb5e602d0a61359a1');
    expect(proof.sources.map(row=>row.file)).toEqual([
      'view/uniapp-ts/scripts/search-hotwords-data-runtime.test.cjs',
      'view/uniapp-ts/scripts/search-hotwords-page-runtime.test.cjs',
      'view/uniapp-ts/scripts/search-hotwords-signed-icon-runtime.test.cjs',
      'view/uniapp-ts/src/composables/useGoodsSearch.ts',
      'view/uniapp-ts/src/pages/goods/search.vue',
      'workers-ts/hosted-test/seckill-qr-delivery.vitest.mjs',
      'workers-ts/src/controllers/api/v1/ProductController.ts',
      'workers-ts/src/controllers/api/v1/PublicController.ts',
      'workers-ts/src/routes/v1/index.ts',
      'workers-ts/test/admin-staff-source-binding.test.ts',
      'workers-ts/test/admin-store-source-binding.test.ts',
      'workers-ts/test/checkout-pickup-source-continuity.test.ts',
      'workers-ts/test/helpers/checkoutPickupHistoricalInput.cjs',
      'workers-ts/test/helpers/kefuProofReaderSourceBinding.ts',
      'workers-ts/test/helpers/migrationMergeSourceBinding.ts',
      'workers-ts/test/helpers/providerHistoricalInputs.ts',
      'workers-ts/test/helpers/workHistoryAdminAudit.ts',
      'workers-ts/test/message-center-source-binding.test.ts',
      'workers-ts/test/presale-business-source-continuity.test.ts',
      'workers-ts/test/reviewed-route-tail-source-binding.test.ts'
    ]);
    expect(projectSearchDiscoveryHistoricalInput('./'+proof.sources[0]!.file,'unmodified')).toBe('unmodified');
    expect(projectSearchDiscoveryHistoricalInput('unrelated.ts','untouched')).toBe('untouched');
  });
  it.each(proof.sources)('restores $file exactly and rejects predecessor and corrupted complete images',row=>{
    const physicalCurrent=physical(row.file);
    const current=projectInviteDashboardHistoricalInput(row.file,physicalCurrent);expect(image(current)).toEqual(row.current);
    const prior=projectSearchDiscoveryHistoricalInput(row.file,physicalCurrent);expect(image(prior)).toEqual(row.predecessor);
    expect(current).not.toBe(prior);
    for(const altered of [prior,physicalCurrent+'\n',physicalCurrent.slice(1),physicalCurrent.replace(/^[\s\S]/u,physicalCurrent[0]==='a'?'b':'a')])
      expect(()=>projectSearchDiscoveryHistoricalInput(row.file,altered)).toThrow('complete current source differs');
  });
});
