import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {describe,expect,it} from 'vitest';
import {projectWalletActivityFrameHistoricalInput} from './helpers/walletActivityFrameHistoricalInput';
import {projectWalletLabelColorsCiBudgetHistoricalInput} from './helpers/walletLabelColorsCiBudgetHistoricalInput';
const root=resolve(import.meta.dirname,'../..');
const physical=(file:string)=>readFileSync(resolve(root,file),'utf8');
const image=(value:string)=>({
  bytes:Buffer.byteLength(value),
  sha256:createHash('sha256').update(value).digest('hex'),
  gitBlobSha1:createHash('sha1').update('blob '+Buffer.byteLength(value)+'\0').update(value).digest('hex')
});
const proof=JSON.parse(physical('workers-ts/test/fixtures/wallet-activity-frame-predecessors-20261204.json')) as {
  predecessorCommit:string; sources:Array<{file:string;current:ReturnType<typeof image>;predecessor:ReturnType<typeof image>}>;
};
describe('exact wallet activity frame source successor (historical only)',()=>{
  it('pins only the 8 modified existing source files to the immutable previous release',()=>{
    expect(proof.predecessorCommit).toBe('be19c0f8f93fab9480fb781438746361fd7f761d');
    expect(proof.sources.map(row=>row.file)).toEqual([
      'view/uniapp-ts/scripts/wallet-overview-runtime.test.cjs',
      'view/uniapp-ts/scripts/wallet-recommendations-runtime.test.cjs',
      'view/uniapp-ts/src/components/WalletRecommendations.vue',
      'view/uniapp-ts/src/composables/useWalletRecommendations.ts',
      'workers-ts/hosted-test/seckill-qr-delivery.vitest.mjs',
      'workers-ts/src/routes/v2/index.ts',
      'workers-ts/test/helpers/walletLabelIconsHistoricalInput.cjs',
      'workers-ts/test/wallet-label-icons-source-continuity.test.ts'
    ]);
    expect(projectWalletActivityFrameHistoricalInput('./'+proof.sources[0]!.file,'unmodified')).toBe('unmodified');
    expect(projectWalletActivityFrameHistoricalInput('unrelated.ts','untouched')).toBe('untouched');
  });
  it.each(proof.sources)('restores $file exactly and rejects predecessor and corrupted complete images',row=>{
    const source=physical(row.file);const current=projectWalletLabelColorsCiBudgetHistoricalInput(row.file,source);expect(image(current)).toEqual(row.current);
    const prior=projectWalletActivityFrameHistoricalInput(row.file,source);expect(image(prior)).toEqual(row.predecessor);
    expect(current).not.toBe(prior);
    for(const altered of [prior,source+'\n',source.slice(1),source.replace(/^[\s\S]/u,source[0]==='a'?'b':'a')])
      expect(()=>projectWalletActivityFrameHistoricalInput(row.file,altered)).toThrow('complete current source differs');
  });
});
