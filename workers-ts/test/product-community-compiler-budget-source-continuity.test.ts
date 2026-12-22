import { projectReleaseAppPredecessor } from './helpers/releaseHistoricalInput';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {describe,expect,it} from 'vitest';
import {projectProductCommunityCompilerBudgetHistoricalInput,projectD289ProductCommunityCompilerBudgetHistoricalInput} from './helpers/productCommunityCompilerBudgetHistoricalInput';
import {projectAccountSettingsHistoricalInput} from './helpers/accountSettingsHistoricalInput';
const root=resolve(import.meta.dirname,'../..');
const physical=(file:string)=>readFileSync(resolve(root,file),'utf8');
const image=(value:string)=>({bytes:Buffer.byteLength(value),sha256:createHash('sha256').update(value).digest('hex'),gitBlobSha1:createHash('sha1').update('blob '+Buffer.byteLength(value)+'\0').update(value).digest('hex')});
const proof=JSON.parse(physical('workers-ts/test/fixtures/product-community-compiler-budget-predecessors-20261205.json')) as {predecessorCommit:string;sources:Array<{file:string;current:ReturnType<typeof image>;predecessor:ReturnType<typeof image>}>};
describe('exact product community and compiler budget successor (historical inputs only)',()=>{
  it('pins only the 22 modified existing sources to the immutable exact previous release',()=>{
    expect(proof.predecessorCommit).toBe('db26711f8841e824ec2daed82848865ac772f38b');
    expect(proof.sources.map(row=>row.file)).toEqual([
      ".github/workflows/worker-seckill-qr-delivery-pg16.yml",
      ".github/workflows/workers-runtime-linux.yml",
      "view/uniapp-ts/scripts/product-detail-design-runtime.test.cjs",
      "view/uniapp-ts/scripts/uni-runtime-ci-partition.cjs",
      "view/uniapp-ts/src/config/navigation.ts",
      "view/uniapp-ts/src/pages/goods/productCommunity.vue",
      "workers-ts/hosted-test/seckill-qr-delivery.vitest.mjs",
      "workers-ts/scripts/admin-setting-frontend-parity-audit.ts",
      "workers-ts/scripts/native-typecheck-candidate.mjs",
      "workers-ts/scripts/product-detail-design-coverage.ts",
      "workers-ts/src/routes/v2/index.ts",
      "workers-ts/src/services/content/FabRouteRegistry.ts",
      "workers-ts/test/admin-fab-settings.test.ts",
      "workers-ts/test/admin-product-detail-design-coverage.test.ts",
      "workers-ts/test/ci-gate-capacity.test.ts",
      "workers-ts/test/helpers/providerHistoricalInputs.ts",
      "workers-ts/test/helpers/seckillVisibilitySourceBinding.cjs",
      "workers-ts/test/helpers/walletLabelColorsCiBudgetHistoricalInput.cjs",
      "workers-ts/test/helpers/walletLabelColorsCiBudgetHistoricalInput.ts",
      "workers-ts/test/helpers/walletRouteBinding.ts",
      "workers-ts/test/opening-ad-public-contract-continuity.test.ts",
      "workers-ts/test/wallet-label-colors-ci-budget-source-continuity.test.ts",
    ]);
    expect(projectProductCommunityCompilerBudgetHistoricalInput('./'+proof.sources[0]!.file,'unmodified')).toBe('unmodified');
    expect(projectProductCommunityCompilerBudgetHistoricalInput('unrelated.ts','untouched')).toBe('untouched');
  });
  it.each(proof.sources)('restores $file exactly and rejects predecessor and corrupted complete images',row=>{
    const historical=projectReleaseAppPredecessor(row.file,Buffer.from(physical(row.file))).toString('utf8');
    const actual=projectAccountSettingsHistoricalInput(row.file,historical);expect(image(actual)).toEqual(row.current);
    const before=projectD289ProductCommunityCompilerBudgetHistoricalInput(row.file,actual);expect(image(before)).toEqual(row.predecessor);
    expect(actual).not.toBe(before);
    for(const invalid of [before,actual+'\n',actual.slice(1),actual.replace(/^[\s\S]/u,actual[0]==='a'?'b':'a')])
      expect(()=>projectD289ProductCommunityCompilerBudgetHistoricalInput(row.file,invalid)).toThrow('complete current source differs');
  });
});
