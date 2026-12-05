import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {describe,expect,it} from 'vitest';
import {projectWalletLabelColorsCiBudgetHistoricalInput,projectD288WalletLabelColorsCiBudgetHistoricalInput} from './helpers/walletLabelColorsCiBudgetHistoricalInput';
import {projectProductCommunityCompilerBudgetHistoricalInput} from './helpers/productCommunityCompilerBudgetHistoricalInput';
import {readUniCiHistoricalWorkflow} from './helpers/uniCiWorkflowSourceBinding';
import {projectMigrationMergeInput} from './helpers/providerHistoricalInputs';
const root=resolve(import.meta.dirname,'../..');
const physical=(file:string)=>readFileSync(resolve(root,file),'utf8');
const image=(value:string)=>({
  bytes:Buffer.byteLength(value),
  sha256:createHash('sha256').update(value).digest('hex'),
  gitBlobSha1:createHash('sha1').update('blob '+Buffer.byteLength(value)+'\0').update(value).digest('hex')
});
const proof=JSON.parse(physical('workers-ts/test/fixtures/wallet-label-colors-ci-budget-predecessors-20261204.json')) as {
  predecessorCommit:string; sources:Array<{file:string;current:ReturnType<typeof image>;predecessor:ReturnType<typeof image>}>;
};
describe('exact wallet label colors and CI budget source successor (historical only)',()=>{
  it('pins only the 13 modified existing source files to the immutable previous release',()=>{
    expect(proof.predecessorCommit).toBe('c8e489d49e82632c127b18fc4cd4046dd032a358');
    expect(proof.sources.map(row=>row.file)).toEqual([
      '.github/workflows/workers-runtime-linux.yml',
      'view/uniapp-ts/scripts/wallet-overview-runtime.test.cjs',
      'view/uniapp-ts/scripts/wallet-recommendations-runtime.test.cjs',
      'view/uniapp-ts/scripts/workflow-source-continuity.cjs',
      'view/uniapp-ts/scripts/workflow-source-continuity.test.cjs',
      'view/uniapp-ts/src/components/WalletRecommendations.vue',
      'view/uniapp-ts/src/composables/useWalletRecommendations.ts',
      'workers-ts/hosted-test/seckill-qr-delivery.vitest.mjs',
      'workers-ts/src/routes/v2/index.ts',
      'workers-ts/test/helpers/historicalWorkflowPackageBridge.ts',
      'workers-ts/test/helpers/providerHistoricalInputs.ts',
      'workers-ts/test/helpers/walletActivityFrameHistoricalInput.cjs',
      'workers-ts/test/wallet-activity-frame-source-continuity.test.ts'
    ]);
    expect(projectWalletLabelColorsCiBudgetHistoricalInput('./'+proof.sources[0]!.file,'unmodified')).toBe('unmodified');
    expect(projectWalletLabelColorsCiBudgetHistoricalInput('unrelated.ts','untouched')).toBe('untouched');
  });
  it.each(proof.sources)('restores $file exactly and rejects predecessor and corrupted complete images',row=>{
    const source=projectProductCommunityCompilerBudgetHistoricalInput(row.file,physical(row.file));expect(image(source)).toEqual(row.current);
    const prior=projectD288WalletLabelColorsCiBudgetHistoricalInput(row.file,source);expect(image(prior)).toEqual(row.predecessor);
    expect(source).not.toBe(prior);
    for(const altered of [prior,source+'\n',source.slice(1),source.replace(/^[\s\S]/u,source[0]==='a'?'b':'a')])
      expect(()=>projectD288WalletLabelColorsCiBudgetHistoricalInput(row.file,altered)).toThrow('complete current source differs');
  });
});

it('accepts only the verified old Uni merge readport workflow, never physical or corrupted input at that later boundary',()=>{
  const file='.github/workflows/workers-runtime-linux.yml';
  const actual=physical(file);
  const d287=projectWalletLabelColorsCiBudgetHistoricalInput(file,actual);
  const merge=readUniCiHistoricalWorkflow(resolve(root,file),'utf8');
  expect(image(merge)).toMatchObject({bytes:15950,sha256:'95be73a9c5199114841ff8266304bcc6bdf7c8355fb0bece2e249b43cfb69dbd'});
  expect(projectMigrationMergeInput(file,merge)).toBe(merge);
  for(const value of [actual,d287,merge+'\n',merge.slice(1)])
    expect(()=>projectMigrationMergeInput(file,value)).toThrow('Uni historical merge workflow complete current source differs');
});
