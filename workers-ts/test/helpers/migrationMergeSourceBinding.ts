import {projectReleaseAppPredecessor,projectReleaseDependencyPredecessor} from './releaseHistoricalInput';
/** Explicit source views for the two immutable parents of the migration merge.
 * Current runtime tests always import the real merged implementation. Historical
 * byte proofs first verify the full merged image, then reverse only listed exact
 * line edits to their own reviewed parent. A separate accepted-author view binds
 * two later checkpoint changes to their original immutable author proofs.
 * No substring or hash fallback. */
import {createHash} from 'node:crypto';
import {adminStoreLocalFrozenEvidence,readCheckedLocalFrozenLog} from './adminStoreLocalFrozenEvidence';
import {execFileSync as diskExecFileSync} from 'node:child_process';
import {readUniCiHistoricalWorkflow as diskReadFileSync} from './uniCiWorkflowSourceBinding';
import {isAdminAuthorInput,projectAdminAuthorInput,projectMigrationMergeInput} from './providerHistoricalInputs';
import {projectAdminDecorativeOrderNoticeHistoricalInput} from './adminDecorativeOrderNoticeHistoricalInput';
import {projectReviewedRouteTailReportSource} from './reviewedRouteTailReportSources';
import {projectReadAssemblyPredecessor,projectAdminLegacyOperationsPredecessor} from './adminProductShippingTemplateAdminAudit';
import {relative,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=resolve(import.meta.dirname,'../../..');
type Parent='main'|'checkpoint';
interface Edit {start:number;after:string[];before:string[]}
interface Image {current_sha256:string;parent_sha256:string;edits:Edit[]}
interface Binding {current_inventory:string[];parents:Record<Parent,{commit:string;inventory:string[];sources:Record<string,Image>;ast_report:Image}>;checkpoint_accepted_author:{sources:Record<string,Image>;ast_report:Image}}
const raw=diskReadFileSync(resolve(root,'workers-ts/test/fixtures/migration-merge-source-binding-20261030.json'),'utf8');
const sha=(v:string)=>createHash('sha256').update(v).digest('hex');
const PIN='11b657f6c1d223bcc730a21c604c4a89b61d379ac4145ea5b4938559db7ce4cb';
if(sha(raw)!==PIN)throw Error('Migration merge binding bytes differ');
const binding=JSON.parse(raw) as Binding;
function projectImage(file:string,source:string,row:Image):string {
 if(sha(source)!==row.current_sha256)throw Error(`Merged source differs: ${file}`);
 const lines=source.match(/[^\n]*\n|[^\n]+$/g)??[];
 let prior=lines.length;
 for(const edit of [...row.edits].reverse()){
  if(!Number.isSafeInteger(edit.start)||edit.start<0||edit.start+edit.after.length>prior
   ||JSON.stringify(lines.slice(edit.start,edit.start+edit.after.length))!==JSON.stringify(edit.after))throw Error(`Merge inverse edit differs: ${file}`);
  lines.splice(edit.start,edit.after.length,...edit.before);prior=edit.start;
 }
 const value=lines.join('');if(sha(value)!==row.parent_sha256)throw Error(`Merge parent bytes differ: ${file}`);return value;
}
export function projectMigrationMergeSource(file:string,source:string,parent:Parent):string {
 const row=binding.parents[parent].sources[file];return row?projectImage(file,source,row):source;
}
export function projectAcceptedCheckpointSource(file:string,source:string):string {
 const row=binding.checkpoint_accepted_author.sources[file];return row?projectImage(file,source,row):source;
}
function reader(parent:Parent,accepted=false):typeof diskReadFileSync {
 return ((file:Parameters<typeof diskReadFileSync>[0],options?:Parameters<typeof diskReadFileSync>[1])=>{
  // Only accepted byte reads of the exact 150 signed historical log paths.
  // A present logical file always wins and must verify, including its real path.
  if (accepted && options === undefined && typeof file === 'string' && file.endsWith('.log')) {
    const member = adminStoreLocalFrozenEvidence.members.find(row => resolve(root,row.file) === file);
    if (member) return readCheckedLocalFrozenLog(member.file,member.sha256);
  }
  const value=diskReadFileSync(file,options);if(typeof file==='number')return value;
  const path=resolve(typeof file==='string'?file:'href'in file?fileURLToPath(file.href):new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(file));
  const name=relative(root,path).replace(/\\/g,'/');
  // These later changes postdate the unchanged October author fixtures.
  if (accepted && name === 'workers-ts/src/services/admin/AdminProfileSmsService.ts') {
    const previous = projectReleaseAppPredecessor(name, Buffer.from(value));
    return typeof value === 'string' ? previous.toString('utf8') : previous;
  }
  if (accepted && (name === 'view/admin-ts/scripts/exception-page-runtime.test.cjs' ||
      name === 'view/admin-ts/scripts/express-page-runtime.test.cjs')) {
    const previous = projectReleaseDependencyPredecessor(name, value.toString());
    return typeof value === 'string' ? previous : Buffer.from(previous);
  }
  // The accepted App and Admin profile reports pin the same October
  // application mount. The merge did not itself edit this file.
  if (((accepted || parent === 'main') && name === 'workers-ts/src/app.ts') ||
      (parent === 'main' && name === 'view/admin-ts/src/api/order.ts')) {
    if (binding.parents[parent].sources[name] || binding.checkpoint_accepted_author.sources[name])
      throw Error('Application mount unexpectedly has a checkpoint inverse');
    const previous = projectReviewedRouteTailReportSource(name, Buffer.from(value));
    return typeof value === 'string' ? new TextDecoder('utf-8', {fatal:true,ignoreBOM:true}).decode(previous) : previous;
  }
  // The main parent retained the user-filter page. The checkpoint parent
  // already has its own merge inverse for that file.
  // The original root predates the independent SMS provider callback.
  if ((parent === 'main' && name === 'view/admin-ts/src/pages/user/UserList.vue') ||
      ((accepted || parent === 'main') && name === 'workers-ts/src/routes/index.ts')) {
    if (binding.parents.main.sources[name]) throw Error('User list or provider callback unexpectedly has a main merge inverse');
    const physical = typeof value === 'string' ? value : new TextDecoder('utf-8', {fatal:true,ignoreBOM:true}).decode(value);
    const previous = projectAdminLegacyOperationsPredecessor(name, physical);
    return typeof value === 'string' ? previous : Buffer.from(previous, 'utf8');
  }
  if (accepted && (name === 'workers-ts/src/services/admin/AdminPlatformMenuService.ts' ||
      name === 'workers-ts/src/migrations/adminPlatformMenuWriteCapability.ts')) {
    const previous = projectReadAssemblyPredecessor(name, value.toString());
    return typeof value === 'string' ? previous : Buffer.from(previous);
  }
  // First restore the exact pre-delivery sources. Only the membership page
  // had an additional, independent change in the October checkpoint.
  if (name === 'view/admin-ts/src/pages/user/PaidMembership.vue' ||
      name === 'workers-ts/src/services/user/AdminPaidMembershipService.ts') {
    const physical = typeof value === 'string' ? value : new TextDecoder('utf-8', {fatal:true,ignoreBOM:true}).decode(value);
    const previous = projectAdminLegacyOperationsPredecessor(name, physical);
    const original = projectMigrationMergeSource(name, previous, parent);
    const projected = accepted ? projectAcceptedCheckpointSource(name, original) : original;
    return typeof value === 'string' ? projected : Buffer.from(projected, 'utf8');
  }
  // Both parents retained the same video and login clients. Validate the
  // complete new files before restoring grant and login proof handling.
  if (name === 'view/admin-ts/src/stores/auth.ts' ||
      name === 'view/admin-ts/src/components/ProductVideoUploader.vue' ||
      name === 'view/admin-ts/src/api/productVideoUpload.ts') {
    if (binding.parents[parent].sources[name] || binding.checkpoint_accepted_author.sources[name])
      throw Error('Login or video client unexpectedly has a merge inverse');
    const physical = typeof value === 'string' ? value : new TextDecoder('utf-8', {fatal:true,ignoreBOM:true}).decode(value);
    const previous = projectAdminLegacyOperationsPredecessor(name, physical);
    return typeof value === 'string' ? previous : Buffer.from(previous, 'utf8');
  }
  // Level quick edits and store-account protection extend October additions. Verify their
  // physical images and reverse only the reviewed edits for author proofs.
  if (accepted && (name === 'workers-ts/src/services/admin/AdminLevelAuthorService.ts'
    || name === 'workers-ts/test/admin-level-author.test.ts'
    || name === 'workers-ts/src/services/admin/AdminStaffAuthorService.ts'
    // Verify the full usage/account UI, test transport and order dispatch
    // separately before reading the original express-author snapshot.
    || name === 'view/admin-ts/src/pages/system/LogList.vue'
    || name === 'view/admin-ts/src/pages/express/ExpressList.vue'
    || name === 'view/admin-ts/scripts/helpers/express-page-runtime.cjs'
    || name === 'workers-ts/src/services/waybill/OrderWaybillJobService.ts'
    || name === 'view/admin-ts/src/pages/operations/StoreCatalogAuthor.vue'
    || name === 'view/admin-ts/scripts/helpers/store-author-runtime.cjs'
    // The supplier test now resolves only authenticated missing log origins.
    || name === 'workers-ts/test/supplier-product-label-runtime-source-binding.test.ts')) {
    if (binding.parents[parent].sources[name] || binding.checkpoint_accepted_author.sources[name])
      throw Error('Author addition unexpectedly has a checkpoint inverse');
    const physical = typeof value === 'string' ? value : new TextDecoder('utf-8', {fatal:true,ignoreBOM:true}).decode(value);
    const previous = projectAdminLegacyOperationsPredecessor(name, physical);
    return typeof value === 'string' ? previous : Buffer.from(previous, 'utf8');
  }
  // This unchanged checkpoint path must stop at the physical D293 inverse.
  // The separate main-parent provider history goes further to the App author
  // image; the accepted checkpoint's older App reader owns that later inverse.
  if(parent==='checkpoint'&&name==='view/uniapp-ts/scripts/order-detail-lifecycle.test.cjs'){
    if(binding.parents.checkpoint.sources[name]||binding.checkpoint_accepted_author.sources[name])
      throw Error('Order notice runner unexpectedly has an older checkpoint source row');
    const physical=typeof value==='string'?value:new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(value);
    const previous=projectAdminDecorativeOrderNoticeHistoricalInput(name,physical);
    return typeof value==='string'?previous:Buffer.from(previous,'utf8');
  }
  const adminAuthor=accepted&&isAdminAuthorInput(name);
  // The combination-list successor touched the DAO that the checkpoint parent had
  // already accepted unchanged. Its checkpoint reader still needs the exact
  // successor inverse even when no October merge edit exists for that parent.
  const unchangedCheckpointSuccessor=parent==='checkpoint'&&(
    name==='workers-ts/src/dao/activity/ActivityDaos.ts'||
    // PC base author owns the next inverse after the catalogue and merge
    // changes. Its checkpoint parent had no edit of its own for this service.
    (accepted && name==='workers-ts/src/services/product/StoreProductService.ts')||
    // The earlier catalogue metadata successor has its own pinned inverse; its
    // test was an accepted checkpoint addition, not an October merge edit.
    name==='workers-ts/test/diy-seckill-author-catalog.test.ts'||
    // The Store author proof was also retained unchanged by the checkpoint.
    // Its exact D278 inverse is required even without an October source row.
    name==='workers-ts/test/admin-store-source-binding.test.ts'||
    // The Staff author harness is another unchanged checkpoint source; its
    // exact D279 successor inverse must precede direct October App reads.
    name==='workers-ts/test/admin-staff-source-binding.test.ts'||
    // The search discovery successor also changed these six old author inputs
    // that the checkpoint retained; exact successor reversal must run before
    // the original signed-icon/old author projections.
    name==='view/uniapp-ts/src/pages/goods/search.vue'||
    name==='view/uniapp-ts/src/composables/useGoodsSearch.ts'||
    name==='view/uniapp-ts/scripts/search-hotwords-page-runtime.test.cjs'||
    name==='view/uniapp-ts/scripts/search-hotwords-data-runtime.test.cjs'||
    name==='view/uniapp-ts/scripts/search-hotwords-signed-icon-runtime.test.cjs'||
    name==='workers-ts/src/controllers/api/v1/PublicController.ts'||
    name==='view/uniapp-ts/src/api/distributorLevels.ts'||
    name==='view/uniapp-ts/src/composables/useDistributorLevels.ts');
  // Server navigation reconciliation changes a source the main parent retained
  // without an October merge edit. Its historical reader still needs the exact
  // reviewed new inverse before the older membership source tests.
  const fabRegistrySuccessor=name==='workers-ts/src/services/content/FabRouteRegistry.ts'||name==='workers-ts/src/services/content/UserCenterPublicReadService.ts';
  // The main user-filter proof retained the existing directory service. Restore
  // its complete pre-header image before the checkpoint's own older inverse.
  const userDirectorySuccessor=parent==='main'&&name==='workers-ts/src/services/admin/AdminUserListService.ts';
  if(!adminAuthor&&!unchangedCheckpointSuccessor&&!fabRegistrySuccessor&&!userDirectorySuccessor&&!binding.parents[parent].sources[name]&&!(accepted&&binding.checkpoint_accepted_author.sources[name]))return value;
  const text=typeof value==='string'?value:new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(value);
  const input=adminAuthor?projectAdminAuthorInput(name,text):projectMigrationMergeInput(name,text);
  const original=projectMigrationMergeSource(name,input,parent);
  const previous=accepted?projectAcceptedCheckpointSource(name,original):original;
  return typeof value==='string'?previous:Buffer.from(previous,'utf8');
 }) as typeof diskReadFileSync;
}
export const readMainMergePredecessor=reader('main');
export const readCheckpointMergePredecessor=reader('checkpoint');
export const readCheckpointAcceptedAuthorView=reader('checkpoint',true);
export function projectMigrationMergeReport<T>(report:T,parent:Parent):T {
 return JSON.parse(projectImage('actual parent AST report',JSON.stringify(report,null,2)+'\n',binding.parents[parent].ast_report)) as T;
}

export function projectAcceptedCheckpointReport<T>(report:T):T {
 const parent=projectMigrationMergeReport(report,'checkpoint');
 return JSON.parse(projectImage('accepted App author AST report',JSON.stringify(parent,null,2)+'\n',binding.checkpoint_accepted_author.ast_report)) as T;
}

function inventoryReader(parent:Parent):typeof diskExecFileSync {
 return ((...args:unknown[])=>{
  const value=Reflect.apply(diskExecFileSync,undefined,args) as string|Buffer;
  const [command,argv,options]=args;
  if(command!=='git'||!Array.isArray(argv)||JSON.stringify(argv)!==JSON.stringify(['ls-files','-co','--exclude-standard','-z'])||!options||typeof options!=='object')return value;
  const selected=options as {cwd?:string|URL;encoding?:unknown};
  const cwd=typeof selected.cwd==='string'?selected.cwd:selected.cwd instanceof URL?fileURLToPath(selected.cwd.href):undefined;
  if(selected.encoding!=='utf8'||cwd===undefined||resolve(cwd)!==root)return value;
  if(typeof value!=='string')throw Error('Merge inventory requires exact UTF-8 reads');
  const actual=value.split('\0').filter(Boolean).sort();
  if(JSON.stringify(actual)!==JSON.stringify(binding.current_inventory))throw Error('Migration merge complete inventory differs');
  return binding.parents[parent].inventory.join('\0')+'\0';
 }) as typeof diskExecFileSync;
}
export const mainMergePredecessorExecFileSync=inventoryReader('main');
export const checkpointMergePredecessorExecFileSync=inventoryReader('checkpoint');
