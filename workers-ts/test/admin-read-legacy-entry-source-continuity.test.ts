/** Exact D309 changed source images, not a replacement for any acceptance gate. */
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {TextDecoder} from 'node:util';
import {describe,expect,it} from 'vitest';
import {projectD309AdminReadLegacyEntryHistoricalInput as project} from './helpers/adminReadLegacyEntryHistoricalInput';
import {projectLegacyBrowserEntryHistoricalInput as projectD313} from './helpers/legacyBrowserEntryHistoricalInput';
import {isMembershipInput,projectMembershipInput} from './helpers/providerHistoricalInputs';
import {readUniCiHistoricalWorkflow} from './helpers/uniCiWorkflowSourceBinding';
import {readMainMergePredecessor,readCheckpointMergePredecessor,readCheckpointAcceptedAuthorView} from './helpers/migrationMergeSourceBinding';
import {readWechatAppAuthorPredecessor,readPcBaseAuthorPredecessor} from './helpers/wechatAppAuthorSourceBinding';

const root=resolve(import.meta.dirname,'../..');
const require=createRequire(import.meta.url);
const {projectMinimatchPatchPredecessor}=require('../../view/uniapp-ts/scripts/minimatch-patch-source-continuity.cjs') as {
 projectMinimatchPatchPredecessor(file:string,source:string):string;
};
const native=(file:string)=>readFileSync(resolve(root,file));
const sha=(bytes:Uint8Array)=>createHash('sha256').update(bytes).digest('hex');
const decode=(bytes:Uint8Array)=>new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);
const image=(bytes:Uint8Array)=>({bytes:bytes.byteLength,sha256:sha(bytes),
 gitBlobSha1:createHash('sha1').update('blob '+bytes.byteLength+'\0').update(bytes).digest('hex')});
interface Image {bytes:number;sha256:string;gitBlobSha1:string}
interface Row {file:string;current:Image;predecessor:Image;inverseEdits:{start:number;removeBytes:number;restoreUtf8:string}[]}
const raw=native('workers-ts/test/fixtures/admin-read-legacy-entry-predecessors-20261208.json');
const proof=JSON.parse(decode(raw)) as {schema:string;predecessorCommit:string;predecessorTree:string;sources:Row[]};
const controller='workers-ts/src/controllers/api/v1/AdminProductDetailDesignController.ts';
const historicalReaders=[readUniCiHistoricalWorkflow,readMainMergePredecessor,readCheckpointMergePredecessor,
 readCheckpointAcceptedAuthorView,readWechatAppAuthorPredecessor,readPcBaseAuthorPredecessor] as const;

describe('exact physical D309 read-only report entry and design-read successors (historical inputs only)',()=>{
 it('pins the six reviewed production/required frontend paths and only the 21 changed historical proof sources',()=>{
  expect(sha(raw)).toBe('046f0aa446a2416c6dc593cd8e492693a3df604a38f00cfd14ff8640c709f361');
  expect([proof.schema,proof.predecessorCommit,proof.predecessorTree]).toEqual([
   'admin-read-legacy-entry-predecessors/v1','14e0128c34ae92298312bddca2b64df4b3353ee3','f72758a289a378ba7a15a8d7202eef72f6a27c36']);
  expect(proof.sources.map(row=>row.file)).toEqual([
   'view/admin-ts/scripts/admin-navigation-runtime.test.cjs',
   'view/admin-ts/src/router/index.ts',
   controller,
   'workers-ts/src/routes/adminapi.ts',
   'workers-ts/src/routes/v1/index.ts',
   'workers-ts/src/services/admin/AdminPermissionService.ts',
   'workers-ts/test/admin-cms-user-read-admin-audit.test.ts',
   'workers-ts/test/admin-combination-bargain-agreement-index-admin-audit.test.ts',
   'workers-ts/test/admin-geographic-paid-membership-rights-entry-admin-audit.test.ts',
   'workers-ts/test/admin-integral-coupon-legal-content-admin-audit.test.ts',
   'workers-ts/test/admin-integral-discount-growth-records-admin-audit.test.ts',
   'workers-ts/test/admin-paid-membership-spending-entry-admin-audit.test.ts',
   'workers-ts/test/admin-pickup-feature-gate-sign-records-entry-admin-audit.test.ts',
   'workers-ts/test/admin-refund-reason-points-ledger-entry-admin-audit.test.ts',
   'workers-ts/test/admin-seckill-wechat-member-clause-admin-audit.test.ts',
   'workers-ts/test/admin-shipping-wallet-bill-admin-audit.test.ts',
   'workers-ts/test/admin-speechcraft-wechat-category-agent-explanation-admin-audit.test.ts',
   'workers-ts/test/admin-staff-source-binding.test.ts',
   'workers-ts/test/admin-store-source-binding.test.ts',
   'workers-ts/test/helpers/adminPickupFeatureGateSignRecordsEntryAdminAudit.ts',
   'workers-ts/test/helpers/legacyNewsListEntryHistoricalInput.cjs',
   'workers-ts/test/helpers/legacyNewsListEntryHistoricalInput.ts',
   'workers-ts/test/helpers/providerHistoricalInputs.ts',
   'workers-ts/test/legacy-news-list-entry-source-continuity.test.ts',
   'workers-ts/test/message-center-source-binding.test.ts',
   'workers-ts/test/pc-projection-author-historical-inputs.test.ts',
   'workers-ts/test/reviewed-route-tail-source-binding.test.ts',
  ]);
  expect(new Set(proof.sources.map(row=>row.file)).size).toBe(27);
  expect(proof.sources.every(row=>row.inverseEdits.length>0)).toBe(true);
  expect(project('unrelated.ts','untouched')).toBe('untouched');
  for(const row of proof.sources)expect(project('./'+row.file,'untouched')).toBe('untouched');
 });
 it.each(proof.sources)('restores $file exactly and rejects older or corrupt complete images',row=>{
  const physical=native(row.file);
  // One reviewed historical test carries D310's new dependency-reader pin.
  // First verify its full physical D310 image, then run the unchanged D309 leaf.
  const d311=projectD313(row.file,decode(physical));
  const text=row.file==='workers-ts/test/pc-projection-author-historical-inputs.test.ts'
   ?projectMinimatchPatchPredecessor(row.file,d311):d311;
  const current=Buffer.from(text,'utf8');
  expect(image(current)).toEqual(row.current);
  const before=project(row.file,text),bytes=Buffer.from(before,'utf8');
  expect(image(bytes)).toEqual(row.predecessor);
  expect(before).not.toBe(text);
  expect(native(row.file)).toEqual(physical);
  if(row.file==='workers-ts/test/pc-projection-author-historical-inputs.test.ts')
   expect(()=>projectMinimatchPatchPredecessor(row.file,text)).toThrow('complete current source differs');
  for(const bad of [before,text+'\n',text.slice(1),text+text,text.replace(/^[\s\S]/u,text[0]==='a'?'b':'a')]){
   expect(bad).not.toBe(text);
   expect(()=>project(row.file,bad)).toThrow('complete current source differs');
  }
 });
 it('admits only the exact controller at the early no-row author readports and retains both October complete manifest pins',()=>{
  const row=proof.sources.find(x=>x.file===controller)!;
  const actual=native(controller),text=decode(actual),dated=projectD313(controller,text);
  expect(sha(actual)).toBe('6770517024b864d41045e3d06c4c98bf028d5e401743521469ebd3d53e5f7754');
  expect(()=>projectD313(controller,dated)).toThrow('complete current source differs');
  expect(()=>project(controller,text)).toThrow('complete current source differs');
  const prior=project(controller,dated),priorBytes=Buffer.from(prior,'utf8');
  expect(row.predecessor).toMatchObject({bytes:1893,sha256:'2b3de391079d8f06af1d57f59e3a49549d15e62329ec6d0c43eaa0552ababfbc'});
  for(const author of ['wechat-app-author-source-binding-20261028.json','pc-base-author-source-binding-20261028.json']){
   const manifest=JSON.parse(decode(native('workers-ts/audit/'+author))) as {
    observed_unchanged:Record<string,string>;controlled_source_manifest:{path:string;bytes:number;sha256:string}[]};
   if(author==='wechat-app-author-source-binding-20261028.json')expect(manifest.observed_unchanged[controller]).toBe(row.predecessor.sha256);
   else expect(Object.hasOwn(manifest.observed_unchanged,controller)).toBe(false);
   expect(manifest.controlled_source_manifest.filter(r=>r.path===controller)).toEqual([
    {path:controller,bytes:row.predecessor.bytes,sha256:row.predecessor.sha256}]);
  }
  expect(isMembershipInput(controller)).toBe(true);
  expect(isMembershipInput(controller+'.other')).toBe(false);
  expect(projectMembershipInput(controller,text)).toBe(prior);
  expect(()=>projectMembershipInput(controller,prior)).toThrow('complete current source differs');
  const absolute=resolve(root,controller);
  for(const read of historicalReaders){
   expect(read(absolute)).toEqual(priorBytes);
   expect(read(absolute,'utf8')).toBe(prior);
   expect(read(pathToFileURL(absolute),'utf8')).toBe(prior);
   expect(read(Buffer.from(absolute),'utf8')).toBe(prior);
   expect(()=>read(absolute,'ascii')).toThrow();
  }
  expect(native(controller)).toEqual(actual);
  expect(image(Buffer.from(dated))).toEqual(row.current);
 });
});
