import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {describe,expect,it} from 'vitest';
import {projectWalletRecommendationsHistoricalInput} from './helpers/walletRecommendationsHistoricalInput';
import {projectWalletPublicBadgesHistoricalInput} from './helpers/walletPublicBadgesHistoricalInput';
const root=resolve(import.meta.dirname,'../..');
const physical=(file:string)=>readFileSync(resolve(root,file),'utf8');
const image=(value:string)=>({
  bytes:Buffer.byteLength(value),
  sha256:createHash('sha256').update(value).digest('hex'),
  gitBlobSha1:createHash('sha1').update('blob '+Buffer.byteLength(value)+'\0').update(value).digest('hex')
});
const proof=JSON.parse(physical('workers-ts/test/fixtures/wallet-recommendations-app-observed-predecessors-20261204.json')) as {
  predecessorCommit:string; sources:Array<{file:string;current:ReturnType<typeof image>;predecessor:ReturnType<typeof image>}>;
};
describe('exact wallet recommendations and historical App observed source successor (historical only)',()=>{
  it('pins only the 7 modified existing source files to the immutable previous release',()=>{
    expect(proof.predecessorCommit).toBe('6a86a5d6c063ab1c420a424e5ecbc38cc22e4bf5');
    expect(proof.sources.map(row=>row.file)).toEqual([
      'view/uniapp-ts/scripts/wallet-overview-runtime.test.cjs',
      'view/uniapp-ts/src/pages/user/wallet.vue',
      'workers-ts/hosted-test/seckill-qr-delivery.vitest.mjs',
      'workers-ts/src/routes/v2/index.ts',
      'workers-ts/test/admin-wechat-app-author-source-binding.test.ts',
      'workers-ts/test/helpers/openingAdHistoricalInput.cjs',
      'workers-ts/test/opening-ad-source-continuity.test.ts'
    ]);
    expect(projectWalletRecommendationsHistoricalInput('./'+proof.sources[0]!.file,'unmodified')).toBe('unmodified');
    expect(projectWalletRecommendationsHistoricalInput('unrelated.ts','untouched')).toBe('untouched');
  });
  it.each(proof.sources)('restores $file exactly and rejects predecessor and corrupted complete images',row=>{
    const source=physical(row.file);const current=projectWalletPublicBadgesHistoricalInput(row.file,source);expect(image(current)).toEqual(row.current);
    const prior=projectWalletRecommendationsHistoricalInput(row.file,source);expect(image(prior)).toEqual(row.predecessor);
    expect(current).not.toBe(prior);
    for(const altered of [prior,source+'\n',source.slice(1),source.replace(/^[\s\S]/u,source[0]==='a'?'b':'a')])
      expect(()=>projectWalletRecommendationsHistoricalInput(row.file,altered)).toThrow('complete current source differs');
  });
});
