import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {describe,expect,it} from 'vitest';
import {projectWalletPublicBadgesHistoricalInput} from './helpers/walletPublicBadgesHistoricalInput';
import {projectWalletLabelIconsHistoricalInput} from './helpers/walletLabelIconsHistoricalInput';
const root=resolve(import.meta.dirname,'../..');
const physical=(file:string)=>readFileSync(resolve(root,file),'utf8');
const image=(value:string)=>({
  bytes:Buffer.byteLength(value),
  sha256:createHash('sha256').update(value).digest('hex'),
  gitBlobSha1:createHash('sha1').update('blob '+Buffer.byteLength(value)+'\0').update(value).digest('hex')
});
const proof=JSON.parse(physical('workers-ts/test/fixtures/wallet-public-badges-app-proof-predecessors-20261204.json')) as {
  predecessorCommit:string; sources:Array<{file:string;current:ReturnType<typeof image>;predecessor:ReturnType<typeof image>}>;
};
describe('exact wallet public badges and historical App source successor (historical only)',()=>{
  it('pins only the 8 modified existing source files to the immutable previous release',()=>{
    expect(proof.predecessorCommit).toBe('95bcc5170dc7430f3d073607be21ba4c51beb6d5');
    expect(proof.sources.map(row=>row.file)).toEqual([
      'view/uniapp-ts/scripts/wallet-overview-runtime.test.cjs',
      'view/uniapp-ts/scripts/wallet-recommendations-runtime.test.cjs',
      'view/uniapp-ts/src/components/WalletRecommendations.vue',
      'view/uniapp-ts/src/composables/useWalletRecommendations.ts',
      'workers-ts/hosted-test/seckill-qr-delivery.vitest.mjs',
      'workers-ts/src/routes/v2/index.ts',
      'workers-ts/test/helpers/walletRecommendationsHistoricalInput.cjs',
      'workers-ts/test/wallet-recommendations-source-continuity.test.ts'
    ]);
    expect(projectWalletPublicBadgesHistoricalInput('./'+proof.sources[0]!.file,'unmodified')).toBe('unmodified');
    expect(projectWalletPublicBadgesHistoricalInput('unrelated.ts','untouched')).toBe('untouched');
  });
  it.each(proof.sources)('restores $file exactly and rejects predecessor and corrupted complete images',row=>{
    const source=physical(row.file);const current=projectWalletLabelIconsHistoricalInput(row.file,source);expect(image(current)).toEqual(row.current);
    const prior=projectWalletPublicBadgesHistoricalInput(row.file,source);expect(image(prior)).toEqual(row.predecessor);
    expect(current).not.toBe(prior);
    for(const altered of [prior,source+'\n',source.slice(1),source.replace(/^[\s\S]/u,source[0]==='a'?'b':'a')])
      expect(()=>projectWalletPublicBadgesHistoricalInput(row.file,altered)).toThrow('complete current source differs');
  });
});
