/** D308's four exact historical author source reads. No old full inventory or
 * publication gate is waived or claimed; current readers use physical bytes. */
import {createHash} from 'node:crypto';
import {readFileSync as readNativeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {TextDecoder} from 'node:util';
import {describe,expect,it} from 'vitest';
import {isMembershipInput,projectMembershipInput} from './helpers/providerHistoricalInputs';
import {readUniCiHistoricalWorkflow} from './helpers/uniCiWorkflowSourceBinding';
import {readMainMergePredecessor,readCheckpointMergePredecessor,readCheckpointAcceptedAuthorView} from './helpers/migrationMergeSourceBinding';
import {readWechatAppAuthorPredecessor,readPcBaseAuthorPredecessor} from './helpers/wechatAppAuthorSourceBinding';
import {projectLegacyNewsListEntryHistoricalInput} from './helpers/legacyNewsListEntryHistoricalInput';
import {projectAdminReadLegacyEntryHistoricalInput} from './helpers/adminReadLegacyEntryHistoricalInput';

const root=resolve(import.meta.dirname,'../..');
const native=(file:string)=>readNativeFileSync(resolve(root,file));
const sha=(bytes:Uint8Array)=>createHash('sha256').update(bytes).digest('hex');
const decode=(bytes:Uint8Array)=>new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);
const equalBytes=(a:Uint8Array,b:Uint8Array)=>a.length===b.length&&a.every((value,index)=>value===b[index]);
function image(bytes:Uint8Array){
 return {bytes:bytes.byteLength,sha256:sha(bytes),
  gitBlobSha1:createHash('sha1').update('blob '+bytes.byteLength+'\0').update(bytes).digest('hex')};
}
interface Image {bytes:number;sha256:string;gitBlobSha1:string}
interface Row {file:string;current:Image;predecessor:Image;inverseEdits:Array<{start:number;removeBytes:number;restoreUtf8:string}>}
interface Proof {schema:string;predecessorCommit:string;predecessorTree:string;sources:Row[]}
const base='8d312d6270d4d7fe90fdef6ad6062768c8f2efbf',tree='b77e8b721956718eaacf18525f360713877635cf';
const proofRaw=native('workers-ts/test/fixtures/pc-projection-author-predecessors-20261207.json');
const proof=JSON.parse(decode(proofRaw)) as Proof;
const wiringRaw=native('workers-ts/test/fixtures/pc-projection-author-reader-wiring-predecessor-20261207.json');
const wiring=JSON.parse(decode(wiringRaw)) as Proof;
const paths=[
 'view/pc-ts/src/pages/goods/GoodsSearch.vue',
 'workers-ts/src/migrations/workClientCurrentProjection.ts',
 'workers-ts/src/migrations/workExternalTagCurrentProjection.ts',
 'workers-ts/src/migrations/workGroupChatCurrentProjection.ts',
] as const;
const oldAuthorImages=[
 [3728,'c511e6e27af8d1681e937fc6238b77a3b4181bc93a38288ab9b3118126182203'],
 [41376,'3325aba1af542bcb0833ddf63b21a37406d06d0c03dc9165523267de89b1b108'],
 [29533,'bd76d4b4bcb8ef7c71e5270ae29590096c27db29ae2e388fbc9adf4944ef6040'],
 [33666,'60334f487654a7b4da62b95a66b62809712684cdd8d14fc16b5f9541c46a5554'],
] as const;
interface Author {observed_unchanged:Record<string,string>;controlled_source_manifest:Array<{path:string;bytes:number;sha256:string}>}
const app=JSON.parse(decode(native('workers-ts/audit/wechat-app-author-source-binding-20261028.json'))) as Author;
const pc=JSON.parse(decode(native('workers-ts/audit/pc-base-author-source-binding-20261028.json'))) as Author;
const require=createRequire(import.meta.url);
const {projectMinimatchPatchPredecessor}=require('../../view/uniapp-ts/scripts/minimatch-patch-source-continuity.cjs') as {
 projectMinimatchPatchPredecessor(file:string,source:string):string;
};
const {projectD308PcProjectionAuthorWiringHistoricalInput}=require('./helpers/pcProjectionAuthorWiringHistoricalInput.cjs') as {
 projectD308PcProjectionAuthorWiringHistoricalInput(file:string,source:string):string;
};
const {projectD306LegacyNewsListEntryHistoricalInput}=require('./helpers/legacyNewsListEntryHistoricalInput.cjs') as {
 projectD306LegacyNewsListEntryHistoricalInput(file:string,source:string):string;
};
const readers=[
 readUniCiHistoricalWorkflow,readMainMergePredecessor,readCheckpointMergePredecessor,
 readCheckpointAcceptedAuthorView,readWechatAppAuthorPredecessor,readPcBaseAuthorPredecessor,
] as const;

describe('D308 exact PC and projection historical author bytes, not a current inventory view',()=>{
 it('pins exactly four production paths and the separate provider wiring, not a general fallback',()=>{
  expect(sha(proofRaw)).toBe('3f5e77ffc4e4633c6fcf57bd89cae71d697f21a2af45fd30d12d3fea0dbce74b');
  expect(sha(wiringRaw)).toBe('0f53e0131796b632a64e4335b8cf85f1bf8f42cf37779f2bed45baca1ce4e02e');
  expect([proof.schema,proof.predecessorCommit,proof.predecessorTree]).toEqual(['pc-projection-author-predecessors/v1',base,tree]);
  expect([wiring.schema,wiring.predecessorCommit,wiring.predecessorTree]).toEqual(['pc-projection-author-reader-wiring-predecessor/v1',base,tree]);
  expect(proof.sources.map(r=>r.file)).toEqual(paths);
  expect(proof.sources.map(r=>r.inverseEdits.length)).toEqual([20,1,1,2]);
  expect(proof.sources.map(r=>[r.predecessor.bytes,r.predecessor.sha256])).toEqual(oldAuthorImages);
  expect(wiring.sources.map(r=>r.file)).toEqual(['workers-ts/test/helpers/providerHistoricalInputs.ts']);
  expect(wiring.sources[0]!.inverseEdits.length).toBe(1);
  for(const file of paths){
   expect(isMembershipInput(file)).toBe(true);
   expect(isMembershipInput(file+'.other')).toBe(false);
   expect(projectMembershipInput('./'+file,'unrelated')).toBe('unrelated');
  }
  // The frozen old merge fixture and all original gate decision helpers stay
  // byte-for-byte. The old complete inventory still has 8385 entries and
  // this source-only adapter neither calls it nor filters the live git list.
  const merge=native('workers-ts/test/fixtures/migration-merge-source-binding-20261030.json');
  expect(sha(merge)).toBe('11b657f6c1d223bcc730a21c604c4a89b61d379ac4145ea5b4938559db7ce4cb');
  expect((JSON.parse(decode(merge)) as {current_inventory:string[]}).current_inventory.length).toBe(8385);
  expect(sha(native('workers-ts/test/helpers/migrationMergeSourceBinding.ts'))).toBe('16cee577838288e80ed4678fa548a7fa58ad047d070acd52a61efd6e012de61c');
  expect(sha(native('workers-ts/test/helpers/uniCiWorkflowSourceBinding.ts'))).toBe('3aa9949144954b6acc066bd59afe9120f934c3f8430e588f0a08158fc8ea9f46');
  const rechargeReader='workers-ts/test/helpers/rechargeRefundSourceContinuity.ts';
  // D310 changed only the exact dependency-history selector. Restore the
  // complete D309 source before retaining this original D308 reader pin.
  const rechargeD309=projectMinimatchPatchPredecessor(rechargeReader,decode(native(rechargeReader)));
  expect(sha(Buffer.from(rechargeD309,'utf8'))).toBe('f47db7641ad6ac809995058ad89ab012da39d7ebb9be2372896ea78211db313f');
 });
 it.each(proof.sources)('restores $file only at actual historical ports while native source stays current',row=>{
  const absolute=resolve(root,row.file),physical=readNativeFileSync(absolute),source=decode(physical);
  expect(image(physical)).toEqual(row.current);
  const prior=projectMembershipInput(row.file,source),priorBytes=Buffer.from(prior,'utf8');
  expect(image(priorBytes)).toEqual(row.predecessor);
  expect(equalBytes(physical,priorBytes)).toBe(false);
  for(const author of [app,pc]){
   expect(author.controlled_source_manifest.filter(r=>r.path===row.file)).toEqual([
    {path:row.file,bytes:row.predecessor.bytes,sha256:row.predecessor.sha256},
   ]);
  }
  expect(app.observed_unchanged[row.file]).toBe(row.predecessor.sha256);
  for(const read of readers){
   expect(read(absolute)).toEqual(priorBytes);
   expect(read(absolute,'utf8')).toBe(prior);
   expect(read(pathToFileURL(absolute),'utf8')).toBe(prior);
   expect(read(Buffer.from(absolute),'utf8')).toBe(prior);
   expect(()=>read(absolute,'ascii')).toThrow();
  }
  expect(readNativeFileSync(absolute)).toEqual(physical);
  expect(readNativeFileSync(pathToFileURL(absolute),'utf8')).toBe(source);
  for(const drift of [prior,source+'\n',source.slice(1),source+source,source.replace(/^[\s\S]/u,source[0]==='a'?'b':'a')]){
   expect(drift).not.toBe(source);
   expect(()=>projectMembershipInput(row.file,drift)).toThrow('Provider historical inputs complete current source differs');
  }
 });
 it('restores only the precise provider-helper wiring at the explicit latest historical chain, retaining the standalone D306 leaf',()=>{
  const row=wiring.sources[0]!,physical=native(row.file),physicalCurrent=decode(physical);
  const source=projectAdminReadLegacyEntryHistoricalInput(row.file,physicalCurrent);
  expect(image(Buffer.from(source,'utf8'))).toEqual(row.current);
  const prior=projectD308PcProjectionAuthorWiringHistoricalInput(row.file,source);
  expect(image(Buffer.from(prior,'utf8'))).toEqual(row.predecessor);
  expect(projectD306LegacyNewsListEntryHistoricalInput(row.file,source)).toBe(source);
  expect(projectLegacyNewsListEntryHistoricalInput(row.file,physicalCurrent)).toBe(prior);
  expect(equalBytes(native(row.file),physical)).toBe(true);
  for(const drift of [prior,source+'\n',source.slice(1),source+source]){
   expect(()=>projectD308PcProjectionAuthorWiringHistoricalInput(row.file,drift)).toThrow('provider wiring complete current source differs');
   expect(()=>projectLegacyNewsListEntryHistoricalInput(row.file,drift)).toThrow('complete current source differs');
  }
  expect(projectD308PcProjectionAuthorWiringHistoricalInput('./'+row.file,'unrelated')).toBe('unrelated');
  // Physical D306 row input and historic complete inverse are still genuine:
  // an unrelated D308 layer must not alter either byte image.
  const d306=JSON.parse(decode(native('workers-ts/test/fixtures/legacy-news-list-entry-predecessors-20261207.json'))) as Proof;
  const old=d306.sources.find(r=>r.file==='view/uniapp-ts/src/pages.json')!;
  const current=decode(native(old.file));
  const restored=projectD306LegacyNewsListEntryHistoricalInput(old.file,current);
  expect(image(Buffer.from(restored,'utf8'))).toEqual(old.predecessor);
  expect(projectLegacyNewsListEntryHistoricalInput(old.file,current)).toBe(restored);
  expect(()=>projectD306LegacyNewsListEntryHistoricalInput(old.file,restored)).toThrow('complete current source differs');
 });
 it('keeps an unrelated real historical-path read and arbitrary unrelated projector input unchanged',()=>{
  const relative='view/pc-ts/src/pages/goods/GoodsDetail.vue',absolute=resolve(root,relative),physical=readNativeFileSync(absolute);
  expect(isMembershipInput(relative)).toBe(false);
  expect(projectMembershipInput(relative,decode(physical))).toBe(decode(physical));
  expect(readUniCiHistoricalWorkflow(absolute)).toEqual(physical);
  // Do not assert full older author reader identity for unrelated files whose
  // pre-existing historical branches may already legitimately differ.
  expect(projectLegacyNewsListEntryHistoricalInput('unrelated.ts','untouched')).toBe('untouched');
 });
});
