import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {describe,expect,it} from 'vitest';
import {projectOpeningAdHistoricalInput} from './helpers/openingAdHistoricalInput';
import {projectWalletRecommendationsHistoricalInput} from './helpers/walletRecommendationsHistoricalInput';
const root=resolve(import.meta.dirname,'../..');
const physical=(file:string)=>readFileSync(resolve(root,file),'utf8');
const image=(value:string)=>({
  bytes:Buffer.byteLength(value),
  sha256:createHash('sha256').update(value).digest('hex'),
  gitBlobSha1:createHash('sha1').update('blob '+Buffer.byteLength(value)+'\0').update(value).digest('hex')
});
const proof=JSON.parse(physical('workers-ts/test/fixtures/opening-ad-pc-publication-predecessors-20261204.json')) as {
  predecessorCommit:string; sources:Array<{file:string;current:ReturnType<typeof image>;predecessor:ReturnType<typeof image>}>;
};
describe('exact opening ad and historical PC publication source successor (historical only)',()=>{
  it('pins only the 8 modified existing source files to the immutable previous release',()=>{
    expect(proof.predecessorCommit).toBe('b6a1502280f262e5442aea52a40ae9a409436dfd');
    expect(proof.sources.map(row=>row.file)).toEqual([
      'view/uniapp-ts/scripts/diy-page-state-runtime.test.cjs',
      'view/uniapp-ts/scripts/home-coupon-discovery-runtime.test.cjs',
      'view/uniapp-ts/src/pages/index/index.vue',
      'workers-ts/test/admin-wechat-app-author-source-binding.test.ts',
      'workers-ts/test/helpers/walletHistoricalInput.cjs',
      'workers-ts/test/helpers/wechatAppAuthorSourceBinding.ts',
      'workers-ts/test/legacy-content-cache.test.ts',
      'workers-ts/test/wallet-source-continuity.test.ts'
    ]);
    expect(projectOpeningAdHistoricalInput('./'+proof.sources[0]!.file,'unmodified')).toBe('unmodified');
    expect(projectOpeningAdHistoricalInput('unrelated.ts','untouched')).toBe('untouched');
  });
  it.each(proof.sources)('restores $file exactly and rejects predecessor and corrupted complete images',row=>{
    const source=physical(row.file);const current=projectWalletRecommendationsHistoricalInput(row.file,source);expect(image(current)).toEqual(row.current);
    const prior=projectOpeningAdHistoricalInput(row.file,source);expect(image(prior)).toEqual(row.predecessor);
    expect(current).not.toBe(prior);
    for(const altered of [prior,source+'\n',source.slice(1),source.replace(/^[\s\S]/u,source[0]==='a'?'b':'a')])
      expect(()=>projectOpeningAdHistoricalInput(row.file,altered)).toThrow('complete current source differs');
  });
});
