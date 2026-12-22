import { projectReleaseDependencyPredecessor } from './helpers/releaseHistoricalInput';
/** D313 physical source successors for immutable dated proof readers only. */
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {TextDecoder} from 'node:util';
import {describe,expect,it} from 'vitest';
import {projectAdminLegacyOperationsPredecessor} from './helpers/adminProductShippingTemplateAdminAudit';
import {projectLegacyBrowserEntryHistoricalInput as project} from './helpers/legacyBrowserEntryHistoricalInput';
import {isMembershipInput,projectMembershipInput,projectIntegralCouponWorkHistoricalInput} from './helpers/providerHistoricalInputs';
import {readUniCiHistoricalWorkflow} from './helpers/uniCiWorkflowSourceBinding';
import {readMainMergePredecessor,readCheckpointMergePredecessor,readCheckpointAcceptedAuthorView} from './helpers/migrationMergeSourceBinding';
import {readWechatAppAuthorPredecessor,readPcBaseAuthorPredecessor} from './helpers/wechatAppAuthorSourceBinding';

const root=resolve(import.meta.dirname,'../..');
const native=(file:string)=>readFileSync(resolve(root,file));
const sha=(bytes:Uint8Array)=>createHash('sha256').update(bytes).digest('hex');
const decode=(bytes:Uint8Array)=>new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);
const image=(bytes:Uint8Array)=>({bytes:bytes.byteLength,sha256:sha(bytes),
 gitBlobSha1:createHash('sha1').update('blob '+bytes.byteLength+'\0').update(bytes).digest('hex')});
interface Image{bytes:number;sha256:string;gitBlobSha1:string}
interface Row{file:string;current:Image;predecessor:Image;inverseEdits:{start:number;removeBytes:number;restoreUtf8:string}[]}
const raw=native('workers-ts/test/fixtures/legacy-browser-entry-predecessors-20261210.json');
const proof=JSON.parse(decode(raw)) as {schema:string;predecessorCommit:string;predecessorTree:string;sources:Row[]};
const {projectLegacyProviderReader:providerReader,projectD313LegacyBrowserEntryHistoricalInput:leaf,projectCouponWindowReaderPredecessor:couponReader}=
 createRequire(import.meta.url)('./helpers/legacyBrowserEntryHistoricalInput.cjs') as {
  projectD313LegacyBrowserEntryHistoricalInput(file:string,source:string):string;
  projectLegacyProviderReader(file:string,source:string):string;
  projectCouponWindowReaderPredecessor(file:string,source:string):string;
 };
const frontend=[
 'view/admin-ts/scripts/read-only-report-entry-runtime.test.cjs',
 'view/admin-ts/src/router/index.ts',
 'view/supplier-ts/package.json',
 'view/supplier-ts/src/router.ts',
];
const dependencyHistorical=[
 'view/uniapp-ts/scripts/cross-spawn-compat-source-continuity.test.cjs',
 'view/uniapp-ts/scripts/minimatch-patch-source-continuity.cjs',
 'view/uniapp-ts/scripts/minimatch-patch-source-continuity.test.cjs',
];
const production=[
 'workers-ts/src/controllers/api/v1/AdminProductCategoryStyleController.ts',
 'workers-ts/src/routes/adminapi.ts',
 'workers-ts/src/routes/v1/index.ts',
 'workers-ts/src/services/admin/AdminPermissionService.ts',
];
const historical=[
 'workers-ts/test/admin-cms-user-read-admin-audit.test.ts',
 'workers-ts/test/admin-read-legacy-entry-admin-audit.test.ts',
 'workers-ts/test/admin-read-legacy-entry-source-continuity.test.ts',
 'workers-ts/test/admin-staff-source-binding.test.ts',
 'workers-ts/test/admin-store-source-binding.test.ts',
 'workers-ts/test/helpers/adminReadLegacyEntryAdminAudit.ts',
 'workers-ts/test/helpers/adminReadLegacyEntryHistoricalInput.cjs',
 'workers-ts/test/helpers/adminReadLegacyEntryHistoricalInput.ts',
 'workers-ts/test/helpers/providerHistoricalInputs.ts',
 'workers-ts/test/message-center-source-binding.test.ts',
 'workers-ts/test/reviewed-route-tail-source-binding.test.ts',
];
const unchangedEarlyInputs=[
 'workers-ts/src/controllers/api/v1/AdminProductCategoryStyleController.ts',
 'view/supplier-ts/package.json',
 'view/supplier-ts/src/router.ts',
];
const readers=[readUniCiHistoricalWorkflow,readMainMergePredecessor,readCheckpointMergePredecessor,
 readCheckpointAcceptedAuthorView,readWechatAppAuthorPredecessor,readPcBaseAuthorPredecessor] as const;

describe('D313 exact production and historical-workflow successor input binding',()=>{
 it('pins exactly the reviewed changed tracked sources, D311 Git tree and immutable predecessor witness',()=>{
  expect(sha(raw)).toBe('8c31081e5a4d3a9f48f9e93254b3c94546d68fcf9b9ae45ad9bfad05f66d3cdc');
  expect([proof.schema,proof.predecessorCommit,proof.predecessorTree]).toEqual([
    'legacy-browser-entry-predecessors/v1','d5e6118936092f70a53f629f167023567f16babe','cdf1cf75c55ad761f1b0f72d10a2605be4da914c']);
  expect(proof.sources.map(row=>row.file)).toEqual([...frontend,...dependencyHistorical,...production,...historical]);
  expect(new Set(proof.sources.map(row=>row.file)).size).toBe(proof.sources.length);
  expect(proof.sources.every(row=>row.inverseEdits.length>0)).toBe(true);
  expect(project('unrelated.ts','untouched')).toBe('untouched');
  for(const row of proof.sources)expect(project('./'+row.file,'untouched')).toBe('untouched');
 });
 it.each(proof.sources)('restores exact predecessor bytes and rejects corrupt/old input for $file',row=>{
  const require=createRequire(import.meta.url);
  const {projectAdmZipProviderIdentityPredecessor}=require('./helpers/admZipProviderIdentityHistoricalInput.cjs') as {
   projectAdmZipProviderIdentityPredecessor(file:string,source:string):string;
  };
  const {projectAdminCityDeliveryRecordEntryPredecessor}=require('./helpers/adminCityDeliveryRecordEntryHistoricalInput.cjs') as {
   projectAdminCityDeliveryRecordEntryPredecessor(file:string,source:string):string;
  };
  const actual=native(row.file),physical=decode(actual);
  const d314=projectAdminCityDeliveryRecordEntryPredecessor(row.file,couponReader(row.file,physical));
  // The two exact D316 frontend inputs and the one D314 historical helper
  // must each reach the immutable D313 leaf as its complete dated image.
  const text=projectAdmZipProviderIdentityPredecessor(row.file,d314);
  const before=leaf(row.file,text);
  expect(image(Buffer.from(text,'utf8'))).toEqual(row.current);
  expect(image(Buffer.from(before,'utf8'))).toEqual(row.predecessor);
  expect(project(row.file,physical)).toBe(before);
  expect(before).not.toBe(text);
  expect(native(row.file)).toEqual(actual);
  expect(()=>project(row.file,physical+'\n')).toThrow('complete current source differs');
  for(const drift of [before,text+'\n',text.slice(1),text+text,text.replace(/^[\s\S]/u,text[0]==='a'?'b':'a')]){
   expect(drift).not.toBe(text);
   expect(()=>leaf(row.file,drift)).toThrow('complete current source differs');
  }
 });
 it.each(['view/uniapp-ts/src/pages/user/settings.vue','view/uniapp-ts/scripts/account-settings-runtime.test.cjs',
  'workers-ts/test/helpers/workHistoryAdminAudit.ts'])('rejects stale or altered settings audit inputs for %s',file=>{
  const live=decode(native(file)),prior=project(file,live);
  expect(prior).not.toBe(live);
  for(const invalid of [prior,live+'\n',live.slice(1),live+'\ud800'])
   expect(()=>project(file,invalid)).toThrow('complete current source differs');
 });
 it('reconstructs the D331 reader from the verified live image only',()=>{
  const file='workers-ts/test/helpers/providerHistoricalInputs.ts',live=decode(native(file));
  const dated=providerReader(file,live);
  expect(image(Buffer.from(dated))).toEqual({
   bytes:31446,sha256:'56376beb40d51154af8312f5e78a75fb2c0b6753d03e823f461a6175696fa654',
   gitBlobSha1:'1e1181f25ae0a0bbd12d6ca27793b66a66db3a13',
  });
  expect(providerReader('./'+file,live)).toBe(live);
  for(const start of [19923,22221,23119,27628,28140,28488,34528,34820,34877,35169]){
   const changed=Buffer.from(live);
   changed[start]^=1;
   expect(()=>providerReader(file,changed.toString())).toThrow('complete current source differs');
  }
  const checkout=Buffer.from(projectReleaseDependencyPredecessor(file,live));
  expect(()=>providerReader(file,decode(checkout))).toThrow('complete current source differs');
  expect(image(checkout)).toEqual({"bytes":40379,"sha256":"e99aa287b77421a56ad8539ea238c9df93a53ab3e1324ac0396f923008d0aede","gitBlobSha1":"88fe752126a5a9296448fd300e54cfc7e98026b1"});
  const permission=Buffer.concat([checkout.subarray(0,28235),checkout.subarray(29147,29389),checkout.subarray(29445)]);
  expect(()=>providerReader(file,decode(permission))).toThrow('complete current source differs');
  expect(image(permission)).toEqual({"bytes": 39411, "sha256": "afe309ac87063db92f4b05462ab4652446a6fe5e5bb7da5ff8fc1444daee4051", "gitBlobSha1": "059d0eb921404e4a9469988bbf5741d0e94b48c9"});
  const review=Buffer.concat([permission.subarray(0,22174),permission.subarray(22229)]);
  expect(()=>providerReader(file,decode(review))).toThrow('complete current source differs');
  expect(image(review)).toEqual({"bytes": 39356, "sha256": "ec2480430b960bd1ca657384ad7fdf77edea00d7a3273d8445047ac289b91b84", "gitBlobSha1": "7bfa94c46f5c2e6f9d0807a2b48a2f808b801606"});
  const consent=Buffer.concat([review.subarray(0,25107),review.subarray(26477)]);
  expect(()=>providerReader(file,decode(consent))).toThrow('complete current source differs');
  expect(image(consent)).toEqual({"bytes": 37986, "sha256": "a7add17d4c4b3915141037bf8a1804e03f2dbd3c246ae073cbfb101b86b0be8f", "gitBlobSha1": "c6274bbf9caf6c0ae3a205c41035b4bc35dbe4c5"});
  const attachment=Buffer.concat([consent.subarray(0,27052),consent.subarray(27692)]);
  expect(image(attachment)).toEqual({"bytes": 37346, "sha256": "97a72331748d23e0c739d7a6862701c79a8de87192fd109ed3d5426cbc76756a", "gitBlobSha1": "cc90f7f0047dae34be166e798746f24a5a8e2f4b"});
  expect(()=>providerReader(file,decode(attachment))).toThrow('complete current source differs');
  const newest=Buffer.from(decode(attachment).replace('60a50e519e4486c3d4edebbf797abd942d3b250346551ff51245904b099caae3','f7238fc0c751caa4419416d50a1f198c2ca4da189145496ffdfd7d8fe462931c'));
  expect(image(newest)).toEqual({"bytes": 37346, "sha256": "cf65ad0af509bacb140636d5ca1d65d2f5fef297abbf14949c0673c44366efbd", "gitBlobSha1": "96a3382ca85907d068f2087199327fbf14c0685a"});
  expect(()=>providerReader(file,decode(newest))).toThrow('complete current source differs');
  const physical=Buffer.concat([newest.subarray(0,27851),
   Buffer.from("  const predecessor = file === 'workers-ts/test/supplier-order-generations.test.ts'\n"),newest.subarray(28825)]);
  expect(image(physical)).toEqual({bytes:36456,sha256:'97ef57fc557861945cf687b49149572dabd8f279d60e60bdcca5e7b61d115d9b',
   gitBlobSha1:'c5e3215c9bb4cb38dec7870c9c8f279f280d3cac'});
  expect(()=>providerReader(file,decode(physical))).toThrow('complete current source differs');
  expect(physical.subarray(21899,21970).toString()).toBe("  'workers-ts/src/services/supplier/SupplierOfflinePaymentService.ts',\n");
  const previous=Buffer.concat([physical.subarray(0,21899),physical.subarray(21970)]);
  expect(image(previous)).toEqual({bytes:36385,sha256:'a1896db2b2adc1d357aa96e128b7c53786055519af5f60681685cc34b13e0612',
   gitBlobSha1:'22b099a1d128869b872353602fca4f41415f43dd'});
  expect(()=>providerReader(file,decode(previous))).toThrow('complete current source differs');
  for(const offset of [21899,21969,22221+71,23119+71,27628+71,28140+71,28488+71,34528+71,34820+71,34877+71,35169+71]){
   const changed=Buffer.from(physical);
   changed[offset]^=1;
   expect(()=>providerReader(file,decode(changed))).toThrow('complete current source differs');
  }
  const earlier=Buffer.concat([previous.subarray(0,28140),previous.subarray(28489)]);
  expect(image(earlier)).toEqual({bytes:36036,sha256:'545698d793fc1122fe22dd408f959ef8fc0d1c555519cdc505d08e8f034d4a1d',
   gitBlobSha1:'e5aa601acd2beb040c6ab4d4a3842ae0c18941e5'});
  for(const invalid of [decode(earlier),dated,live+'\ud800',live.slice(1)]){
   expect(()=>couponReader(file,invalid)).toThrow('Coupon window reader complete current source differs');
  }
 });
 it('restores only the complete D331 coupon reader before the strict D313 leaf',()=>{
  const file='workers-ts/test/helpers/providerHistoricalInputs.ts';
  const current=decode(native(file)),prior=couponReader(file,current);
  expect(couponReader('./'+file,current)).toBe(current);
  expect(couponReader('workers-ts/src/dao/activity/ActivityDaos.ts',current)).toBe(current);
  expect(image(Buffer.from(prior))).toEqual(proof.sources.find(row=>row.file===file)!.current);
  expect(()=>leaf(file,current)).toThrow('complete current source differs');
  expect(project(file,current)).toBe(leaf(file,prior));
  for(const drift of [prior,current+'\n',current.slice(1),current+'\ud800',
    current.replace('const couponWindowDao','const couponWindowDax'),
    current.replace('return reverse(couponWindowDao, source)','return reverse(couponWindowDax, source)')]){
   expect(drift).not.toBe(current);
   expect(()=>project(file,drift)).toThrow('Coupon window reader complete current source differs');
  }
 });
 it('rejects previous and corrupted DAO bytes before the dated presale proof',()=>{
  const file='workers-ts/src/dao/activity/ActivityDaos.ts',current=decode(native(file));
  const prior=projectIntegralCouponWorkHistoricalInput(file,current);
  const presale=JSON.parse(decode(native('workers-ts/test/fixtures/presale-finance-integral-work-predecessors-20261203.json'))) as {sources:Row[]};
  expect(image(Buffer.from(prior))).toEqual(presale.sources.find(row=>row.file===file)!.current);
  expect(projectIntegralCouponWorkHistoricalInput('./'+file,current)).toBe(current);
  for(const drift of [prior,current+'\n',current.slice(1),current.replace('!couponClaimUseWindow',' couponClaimUseWindow')]){
   expect(drift).not.toBe(current);
   expect(()=>projectIntegralCouponWorkHistoricalInput(file,drift)).toThrow('complete current source differs');
  }
 });
 it('admits the four affected D310/D311 historical dependency selections only before their unchanged exact leaves',()=>{
  const require=createRequire(import.meta.url);
  const {isMinimatchPatchSource,projectMinimatchPatchPredecessor,projectD310MinimatchPatchPredecessor}=require('../../view/uniapp-ts/scripts/minimatch-patch-source-continuity.cjs') as {
   isMinimatchPatchSource(file:string):boolean;
   projectMinimatchPatchPredecessor(file:string,source:string):string;
   projectD310MinimatchPatchPredecessor(file:string,source:string):string;
  };
  const {projectCrossSpawnCompatibilityPredecessor}=require('../../view/uniapp-ts/scripts/cross-spawn-compat-source-continuity.cjs') as {
   projectCrossSpawnCompatibilityPredecessor(file:string,source:string):string;
  };
  const selected=[
   dependencyHistorical[1]!,dependencyHistorical[2]!,
   'workers-ts/test/admin-read-legacy-entry-source-continuity.test.ts',
   'workers-ts/test/helpers/adminReadLegacyEntryHistoricalInput.cjs',
  ];
  for(const file of selected){
   const physical=decode(native(file)),d311=project(file,physical);
   expect(isMinimatchPatchSource(file),file).toBe(true);
   const dated=projectD310MinimatchPatchPredecessor(file,projectCrossSpawnCompatibilityPredecessor(file,d311));
   expect(projectMinimatchPatchPredecessor(file,physical),file).toBe(dated);
   expect(()=>projectMinimatchPatchPredecessor(file,d311),file).toThrow('complete current source differs');
   expect(()=>projectMinimatchPatchPredecessor(file,physical+'\n'),file).toThrow('complete current source differs');
   expect(decode(native(file)),file).toBe(physical);
  }
  for(const file of [frontend[1]!,dependencyHistorical[0]!]){
   const physical=decode(native(file));
   expect(isMinimatchPatchSource(file),file).toBe(false);
   expect(projectMinimatchPatchPredecessor(file,physical),file).toBe(physical);
  }
 });
 it.each(unchangedEarlyInputs)('proves historical early/no-row reader identity for $file against both old full inventories',file=>{
  const row=proof.sources.find(item=>item.file===file)!;
  const actual=native(file),text=decode(actual),prior=project(file,text),priorBytes=Buffer.from(prior,'utf8');
  for(const author of ['wechat-app-author-source-binding-20261028.json','pc-base-author-source-binding-20261028.json']){
   const manifest=JSON.parse(decode(native('workers-ts/audit/'+author))) as {
    observed_unchanged:Record<string,string>;controlled_source_manifest:{path:string;bytes:number;sha256:string}[]};
   if(author==='wechat-app-author-source-binding-20261028.json')expect(manifest.observed_unchanged[file]).toBe(row.predecessor.sha256);
   else expect(Object.hasOwn(manifest.observed_unchanged,file)).toBe(false);
   expect(manifest.controlled_source_manifest.filter(item=>item.path===file)).toEqual([
    {path:file,bytes:row.predecessor.bytes,sha256:row.predecessor.sha256}]);
  }
  expect(isMembershipInput(file)).toBe(true);
  expect(isMembershipInput(file+'.other')).toBe(false);
  expect(projectMembershipInput(file,text)).toBe(prior);
  expect(()=>projectMembershipInput(file,prior)).toThrow('complete current source differs');
  const absolute=resolve(root,file);
  for(const read of readers){
   expect(read(absolute)).toEqual(priorBytes);
   expect(read(absolute,'utf8')).toBe(prior);
   expect(read(pathToFileURL(absolute),'utf8')).toBe(prior);
   expect(read(Buffer.from(absolute),'utf8')).toBe(prior);
   expect(()=>read(absolute,'ascii')).toThrow();
  }
  expect(native(file)).toEqual(actual);
  // D313 predates the category adapter in the independently bound D336 operations proof.
  const original=projectReleaseDependencyPredecessor(file,text);
  const d313=projectAdminLegacyOperationsPredecessor(file,original);
  expect(image(Buffer.from(d313,'utf8'))).toEqual(row.current);
  if(file===production[0]){
   expect(image(actual).sha256).toBe('77142df2734a8d37fa0f1bbc9bb5f41e2a0357bf68241d7fc9ed52d2771be71b');
   expect(()=>projectAdminLegacyOperationsPredecessor(file,d313)).toThrow('complete current source differs');
  }else expect(d313).toBe(original);
 });
});
