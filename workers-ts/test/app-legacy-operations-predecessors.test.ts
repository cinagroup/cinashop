import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { readCheckpointAcceptedAuthorView, readMainMergePredecessor } from './helpers/migrationMergeSourceBinding';
import { adminStoreLocalFrozenEvidence, readCheckedLocalFrozenLog } from './helpers/adminStoreLocalFrozenEvidence';
import { projectAppObservedUnchangedDigest } from './helpers/appObservedUnchangedPredecessor';

const root = resolve(import.meta.dirname, '../..');
const original = JSON.parse(readFileSync(resolve(root, 'workers-ts/audit/wechat-app-author-source-binding-20261028.json'), 'utf8')) as {
  observed_unchanged: Record<string,string>;
};
const proof = JSON.parse(readFileSync(resolve(import.meta.dirname, 'fixtures/app-legacy-operations-predecessors-20261211.json'), 'utf8')) as {
  members: { file: string; index: number; chunkStart: number }[];
};

const shopOrigins = JSON.parse(readFileSync(resolve(import.meta.dirname, 'fixtures/app-shop-origins-predecessors-20261220.json'), 'utf8')) as typeof proof.members;
const merge = JSON.parse(readFileSync(resolve(import.meta.dirname, 'fixtures/app-si-merge-predecessors-20261220.json'), 'utf8')) as typeof proof.members;
const neighbors = JSON.parse(readFileSync(resolve(import.meta.dirname, 'fixtures/app-out-payment-predecessors-20261219.json'), 'utf8')) as typeof proof.members;

const orders = JSON.parse(readFileSync(resolve(import.meta.dirname, 'fixtures/app-order-notification-predecessors-20261219.json'), 'utf8')) as typeof proof.members;

const categories = JSON.parse(readFileSync(resolve(import.meta.dirname, 'fixtures/app-category-neighbors-20261219.json'), 'utf8')) as typeof proof.members;

const erp = JSON.parse(readFileSync(resolve(import.meta.dirname, 'fixtures/app-erp-neighbors-20261220.json'), 'utf8')) as typeof proof.members;

const shelf = JSON.parse(readFileSync(resolve(import.meta.dirname, 'fixtures/app-shelf-neighbors-20261220.json'), 'utf8')) as typeof proof.members;

const erpInputs = JSON.parse(readFileSync(resolve(import.meta.dirname, 'fixtures/app-erp-product-input-predecessor-20261220.json'), 'utf8')) as typeof proof.members;
const cashier = JSON.parse(readFileSync(resolve(import.meta.dirname, 'fixtures/app-cashier-neighbors-20261220.json'), 'utf8')) as typeof proof.members;
const timerTests = JSON.parse(readFileSync(resolve(import.meta.dirname, 'fixtures/app-timer-test-neighbors-20261220.json'), 'utf8')) as typeof proof.members;

it('checks the full historical mini-share test against the independently signed WeChat archive',()=>{
  const raw=readFileSync(resolve(root,'workers-ts/audit/wechat-base-author-source-binding-20261027.json'));
  expect(createHash('sha256').update(raw).digest('hex')).toBe('83044aa84930da025bc1aeb4f902e4c5824b53a69c0633b443abe874726f0341');
  const rows=JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(raw)).sources.filter((row:{file:string})=>row.file===timerTests[1].file);
  expect(rows).toHaveLength(1);
  expect(rows[0].edits).toHaveLength(1);
  expect(createHash('sha256').update(rows[0].edits[0].after_source).digest('hex')).toBe(original.observed_unchanged[timerTests[1].file]);
});

const work = JSON.parse(readFileSync(resolve(import.meta.dirname, 'fixtures/app-customer-work-neighbors-20261220.json'), 'utf8')) as typeof proof.members;

const cancellation = JSON.parse(readFileSync(resolve(import.meta.dirname, 'fixtures/app-city-cancel-form-predecessor-20261220.json'), 'utf8')) as typeof proof.members;

const replay = JSON.parse(readFileSync(resolve(import.meta.dirname, 'fixtures/app-erp-replay-predecessors-20261220.json'), 'utf8')) as typeof proof.members;

const login = JSON.parse(readFileSync(resolve(import.meta.dirname, 'fixtures/app-login-neighbors-20261219.json'), 'utf8')) as typeof proof.members;

const inventory = JSON.parse(readFileSync(resolve(import.meta.dirname, 'fixtures/app-inventory-neighbors-20261219.json'), 'utf8')) as typeof proof.members;

it.each([...proof.members, ...shopOrigins, ...merge.filter(row=>!proof.members.some(item=>item.index===row.index)), ...neighbors, ...orders, ...categories, ...inventory, ...login, ...erp, ...shelf, ...erpInputs, ...timerTests, ...cashier, ...work, ...cancellation, ...replay.filter(row => row.index === 3375)])('recovers the exact signed App inventory member $file and rejects altered live images', ({ file, index, chunkStart }) => {
  const path = resolve(root, file), native = readFileSync(path), checkpoint = readCheckpointAcceptedAuthorView(path);
  const [name, expected] = Object.entries(original.observed_unchanged)[index]!;
  expect(name).toBe(file);
  expect(createHash('sha256').update(native).digest('hex')).not.toBe(expected);
  const project = (data: Uint8Array, accepted: Uint8Array, start = chunkStart, catalog = original) =>
    projectAppObservedUnchangedDigest(file, start, data, accepted, catalog);
  expect(project(native, checkpoint)).toBe(expected);
  if (file === 'workers-ts/src/services/admin/AdminLevelAuthorService.ts' || file === 'workers-ts/test/admin-level-author.test.ts') {
    expect(createHash('sha256').update(checkpoint).digest('hex')).toBe(expected);
    expect(() => project(native, native)).toThrow('native and checkpoint images differ');
  }
  if (index === 150 || index === 431 || index === 3751) {
    expect(createHash('sha256').update(checkpoint).digest('hex')).toBe(expected);
    expect(() => project(native, native)).toThrow('native and checkpoint images differ');
    expect(() => project(checkpoint, checkpoint)).toThrow('complete current source differs');
  }
  if (index === 385 || index === 552) {
    expect(file).toBe(index === 385 ? 'view/admin-ts/src/pages/Login.vue' : 'view/admin-ts/src/stores/auth.ts');
    expect(createHash('sha256').update(checkpoint).digest('hex')).toBe(expected);
    expect(() => project(native,native)).toThrow('native and checkpoint images differ');
    expect(() => project(checkpoint,checkpoint)).toThrow('complete current source differs');
  }
  if (index === 283 || index === 331) {
    expect(file).toBe(index === 283 ? 'view/admin-ts/src/api/productVideoUpload.ts' : 'view/admin-ts/src/components/ProductVideoUploader.vue');
    expect(createHash('sha256').update(checkpoint).digest('hex')).toBe(expected);
    expect(() => project(native, native)).toThrow('native and checkpoint images differ');
    expect(() => project(checkpoint, checkpoint)).toThrow('complete current source differs');
  }
  if (file === 'workers-ts/src/services/admin/AdminStaffAuthorService.ts') {
    expect(index).toBe(3261);
    expect(checkpoint.byteLength).toBe(20598);
    expect(createHash('sha256').update(checkpoint).digest('hex')).toBe(expected);
    expect(() => project(native, native)).toThrow('native and checkpoint images differ');
    expect(() => project(checkpoint, checkpoint)).toThrow('complete current source differs');
  }
  if (file === 'workers-ts/src/services/system/AttachmentService.ts') {
    expect(index).toBe(3710);
    expect(createHash('sha256').update(checkpoint).digest('hex')).toBe(expected);
    expect(() => project(native, native)).toThrow('native and checkpoint images differ');
    expect(() => project(checkpoint, checkpoint)).toThrow('complete current source differs');
  }
  if (file === 'workers-ts/src/services/wechat/WechatLiveService.ts') {
    expect(index).toBe(3762);
    expect(createHash('sha256').update(checkpoint).digest('hex'))
      .toBe('89fc66b9e22d2c530f81a5121ff172e52c32df0205bf411960624c89c0512ce5');
    expect(createHash('sha256').update(readMainMergePredecessor(path)).digest('hex'))
      .toBe('7be67e89345dcd6dd0900d153e57c17265c7f616f9e8e14fd5803e6014980bc8');
    expect(() => project(native, native)).toThrow('native and checkpoint images differ');
    expect(() => project(checkpoint, checkpoint)).toThrow('complete current source differs');
  }
  if (file === 'workers-ts/src/services/wechat/WechatMiniProgramCodeService.ts') {
    expect(index).toBe(3764);
    expect(Buffer.from(checkpoint).equals(native)).toBe(true);
    const main = readMainMergePredecessor(path);
    expect(createHash('sha256').update(main).digest('hex')).toBe(expected);
    expect(() => project(native, main)).toThrow('native and checkpoint images differ');
  }
  if (file === 'workers-ts/src/services/kefu/KefuRealtimeService.ts') {
    expect(index).toBe(3392);
    expect(createHash('sha256').update(checkpoint).digest('hex'))
      .toBe('99d39273f759e43b63146aaffc4c74ea8b425821a9196ea0d6a1b9bb69e1ca25');
    expect(() => project(native, native)).toThrow('native and checkpoint images differ');
  }
  if (file === 'workers-ts/src/controllers/supplier/SupplierProductVideoController.ts' || file === 'workers-ts/src/controllers/supplier/SupplierController.ts' || file === 'workers-ts/test/supplier-order-generations.test.ts') {
    expect(createHash('sha256').update(checkpoint).digest('hex')).toBe(index === 2497
      ? '51db4cc8687d1ea9df2a5ce4e0fac498a76b817f402afed465370884bd81d117' : expected);
    expect(() => project(native, native)).toThrow('native and checkpoint images differ');
    expect(() => project(checkpoint, checkpoint)).toThrow('complete current source differs');
  }
  if (file === 'workers-ts/src/routes/supplierapi.ts') {
    expect(createHash('sha256').update(checkpoint).digest('hex'))
      .toBe('a4c8b281507572139752a61223b5f5c907e8801463896181a73dac8daff16944');
    expect(() => project(native, native)).toThrow('native and checkpoint images differ');
  }
  if ([...shopOrigins, ...merge, ...orders, ...inventory, ...login, ...erp, ...shelf, ...erpInputs, ...timerTests, ...cashier, ...work, ...cancellation].some(row => row.file === file)) {
    const badCheckpoint = Buffer.from(checkpoint);
    badCheckpoint[badCheckpoint.length - 1] ^= 1;
    expect(() => project(native, badCheckpoint)).toThrow('native and checkpoint images differ');
    if (!Buffer.from(native).equals(checkpoint)) {
      expect(() => project(native, native)).toThrow('native and checkpoint images differ');
      expect(() => project(checkpoint, checkpoint)).toThrow('complete current source differs');
    }
  }
  const altered = Buffer.from(native);
  altered[Math.floor(native.length / 2)] ^= 1;
  for (const corrupt of [altered, native.subarray(1), Buffer.concat([native, Buffer.from('\n')])]) {
    expect(() => project(corrupt, corrupt)).toThrow('complete current source differs');
  }
  expect(() => project(native, altered)).toThrow('native and checkpoint images differ');
  expect(() => project(native, checkpoint, chunkStart + 32)).toThrow('file not in exact chunk scope');
  expect(() => project(native, checkpoint, chunkStart, {
    observed_unchanged: { ...original.observed_unchanged, [file]: '0'.repeat(64) },
  })).toThrow('original proof inventory differs');
});

it('restores the accepted withdrawal source through the migration merge checkpoint', () => {
  const path = resolve(root, 'workers-ts/src/services/user/UserWithdrawalService.ts');
  expect(createHash('sha256').update(readCheckpointAcceptedAuthorView(path)).digest('hex'))
    .toBe('727f749ca2dc7467149d92f61d27c99a9b9007b9eace334a60fd87b3bcf75f07');
});

it('binds only the five review sync additions in the supplier route chunk to the original App runner',()=>{
  const file='workers-ts/src/services/MigrationService.ts', path=resolve(root,file);
  const native=Buffer.from(readFileSync(path)), accepted=Buffer.from(readCheckpointAcceptedAuthorView(path));
  const digest=(bytes:Uint8Array)=>createHash('sha256').update(bytes).digest('hex');
  const project=(live:Uint8Array,checkpoint:Uint8Array,start=3008)=>
    projectAppObservedUnchangedDigest(file,start,live,checkpoint,original);
  expect(accepted.equals(native)).toBe(true);
  const lines=native.toString('utf8').split('\n');
  const additions=[
    [1,["import { REVIEW_COMMUNITY_SYNC_SQL } from '@/migrations/reviewCommunitySync';",
      "import { runReviewCommunitySync } from '@/migrations/runReviewCommunitySync';"]],
    [121,['  reviewCommunitySyncSqlForVerification(): string { return this.migration_0185(); }','']],
    [628,['      this.migration_0185(),']],
    [633,['        if (i === 185) {','          await runReviewCommunitySync(this.container.db);',
      "          executed.push('0185');",'          continue;','        }']],
    [8941,['  private migration_0185(): string { return REVIEW_COMMUNITY_SYNC_SQL; }']],
  ] as const;
  for (const [line,inserted] of [...additions].reverse()) {
    expect(lines.splice(line-1,inserted.length)).toEqual(inserted);
  }
  const before=Buffer.from(lines.join('\n'));
  expect(Object.entries(original.observed_unchanged)[3014]).toEqual([file,digest(before)]);
  expect(project(native,accepted)).toBe(digest(before));
  expect(()=>project(native,accepted,3040)).toThrow('file not in exact chunk scope');
  expect(()=>project(native,before)).toThrow('native and checkpoint images differ');
  for(const bad of [before,Buffer.from(native.toString().replace('i === 185','i === 184')),native.subarray(1),
      Buffer.concat([native,Buffer.from('\n')])])
    expect(()=>project(bad,bad)).toThrow('complete current source differs');
});

it('binds the ERP callback dispatch change to its exact signed predecessor', () => {
  const file = 'workers-ts/src/services/erp/ErpService.ts', path = resolve(root, file);
  const native = readFileSync(path), checkpoint = readCheckpointAcceptedAuthorView(path);
  const project = (live: Uint8Array, accepted: Uint8Array, start = 3360) =>
    projectAppObservedUnchangedDigest(file, start, live, accepted, original);
  const [name, digest] = Object.entries(original.observed_unchanged)[3381]!;
  expect(name).toBe(file);
  expect(project(native, checkpoint)).toBe(digest);
  expect(() => project(native, checkpoint, 3392)).toThrow('file not in exact chunk scope');
  expect(() => project(native, native.subarray(1))).toThrow('native and checkpoint images differ');
  for (const changed of [native.subarray(1), Buffer.from(native.toString().replace('deliverErpOrder', 'otherOrder'))])
    expect(() => project(changed, changed)).toThrow('complete current source differs');
});

it('binds the approved log inventory to the express proof and rejects unlisted files', () => {
  const frozen = JSON.parse(readFileSync(resolve(root, 'workers-ts/audit/express-author-source-binding-20261026.json'),
    'utf8')).frozen_predecessor_evidence as Record<string,string>;
  const logs = adminStoreLocalFrozenEvidence.members;
  expect(logs).toHaveLength(150);
  // The express suite verifies the actual bytes. Keep this manifest test
  // independent of local log availability on other machines.
  for (const { file, sha256 } of logs) expect(frozen[file]).toBe(sha256);
  const member = logs[0]!;
  expect(() => readCheckedLocalFrozenLog(member.file, '0'.repeat(64))).toThrow('identity differs');
  expect(() => readCheckedLocalFrozenLog(member.file + '.other.log', member.sha256)).toThrow('identity differs');
  expect(() => readCheckpointAcceptedAuthorView(resolve(root, member.file + '.other.log'))).toThrow(/ENOENT/);
});

it.each([[3374,'ErpInput'],[3379,'ErpProviderPolicy']] as const)(
  'restores ERP JSON member %i through its own prior source', (index, name) => {
    const file = 'workers-ts/src/services/erp/' + name + '.ts', path = resolve(root, file);
    const native = readFileSync(path), accepted = readCheckpointAcceptedAuthorView(path);
    const project = (live: Uint8Array, checkpoint: Uint8Array, start = 3360) =>
      projectAppObservedUnchangedDigest(file, start, live, checkpoint, original);
    const [expected, digest] = Object.entries(original.observed_unchanged)[index]!;
    expect(file).toBe(expected);
    expect(project(native, accepted)).toBe(digest);
    expect(() => project(native, accepted, 3392)).toThrow('file not in exact chunk scope');
    expect(() => project(native, native.subarray(1))).toThrow('native and checkpoint images differ');
    const changed = Buffer.from(native.toString().replace('isErpJson','isAnyJson'));
    for (const bad of [changed,native.subarray(1),Buffer.concat([native,Buffer.from('\n')])])
      expect(() => project(bad,bad)).toThrow('complete current source differs');
  });

it('restores supplier menu permission checks through both exact predecessors', () => {
  const file = 'workers-ts/src/services/supplier/SupplierPermissionService.ts';
  const path = resolve(root, file), native = readFileSync(path);
  const project = (live: Uint8Array, checkpoint: Uint8Array, start = 3648) =>
    projectAppObservedUnchangedDigest(file, start, live, checkpoint, original);
  const [expected, digest] = Object.entries(original.observed_unchanged)[3656]!;
  expect(file).toBe(expected);
  expect(project(native, readCheckpointAcceptedAuthorView(path))).toBe(digest);
  expect(() => project(native, native, 3616)).toThrow('file not in exact chunk scope');
  const modified = Buffer.from(native.toString().replace('scan_list|offline_scan', 'scan_list'));
  expect(() => project(native, modified)).toThrow('native and checkpoint images differ');
  expect(() => project(modified, modified)).toThrow('complete current source differs');
});

it('restores the ERP provider facts page validator through its cancellation predecessor', () => {
  const file = 'workers-ts/src/services/erp/ErpProviderFacts.ts', path = resolve(root,file);
  const native = readFileSync(path);
  const project = (live: Uint8Array, checkpoint: Uint8Array, start = 3360) =>
    projectAppObservedUnchangedDigest(file, start, live, checkpoint, original);
  const [name,digest] = Object.entries(original.observed_unchanged)[3378]!;
  expect(name).toBe(file);
  expect(project(native, readCheckpointAcceptedAuthorView(path))).toBe(digest);
  expect(() => project(native, native, 3392)).toThrow('file not in exact chunk scope');
  const changed = Buffer.from(native.toString().replace('data.page_count !== 1','data.page_count !== 2'));
  expect(() => project(native, changed)).toThrow('native and checkpoint images differ');
  expect(() => project(changed, changed)).toThrow('complete current source differs');
});
