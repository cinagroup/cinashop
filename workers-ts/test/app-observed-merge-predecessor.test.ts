import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { isAppObservedUnchangedHistoricalSource, projectAppObservedUnchangedDigest } from './helpers/appObservedUnchangedPredecessor';
import { readCheckpointAcceptedAuthorView } from './helpers/migrationMergeSourceBinding';
import { decodeMembershipAuditBytes, membershipLiveAuditProof, reverseMembershipAuditInput } from './helpers/membershipAuditReaderSourceBinding';
import { projectReviewedRouteTailReportSource } from './helpers/reviewedRouteTailReportSources';
import { projectAdminLegacyOperationsPredecessor } from './helpers/adminProductShippingTemplateAdminAudit';
import { projectMigrationMergeInput } from './helpers/providerHistoricalInputs';

const root = resolve(import.meta.dirname, '../..');
const sha = (bytes: Uint8Array | string) => createHash('sha256').update(bytes).digest('hex');
const audit = readFileSync(resolve(root, 'workers-ts/audit/wechat-app-author-source-binding-20261028.json'));
const { observed_unchanged } = JSON.parse(decodeMembershipAuditBytes(audit)) as { observed_unchanged: Record<string, string> };
const entries = Object.entries(observed_unchanged);
const reviewed = [
  [230, 'view/admin-ts/src/api/enterpriseWechat.ts'],
  [436, 'view/admin-ts/src/pages/finance/RechargeOrders.vue'],
  [736, 'view/common/orderListState.ts'],
  [763, 'view/common/seckillPurchase.ts'],
  [1172, 'view/uniapp-ts/scripts/diy-navigation-runtime.test.cjs'],
  [1174, 'view/uniapp-ts/scripts/diy-page-state-runtime.test.cjs'],
  [1181, 'view/uniapp-ts/scripts/diy-state-widgets-runtime.test.cjs'],
  [3913, 'workers-ts/test/admin-fab-settings.test.ts'],
  [4945, 'workers-ts/test/integral-storefront-compatibility.test.ts'],
] as const;

// Neighboring pages have independent proofs at their signed positions.
const usagePage = [431, 'view/admin-ts/src/pages/express/ExpressList.vue'] as const;
const reviewPage = [440, 'view/admin-ts/src/pages/kefu/KefuList.vue'] as const;
const levelPage = [445, 'view/admin-ts/src/pages/level/LevelList.vue'] as const;
const replyPage = [424, 'view/admin-ts/src/pages/content/WechatContent.vue'] as const;

describe('unchanged App entries with exact route, membership and merge predecessors', () => {
  it('selects only the reviewed paths in the six original chunks', () => {
    expect(sha(audit)).toBe('2b7be99b30a9e637f93656e89cea53e7fde7c36c9c19dd626ec5b4259a323c8d');
    for (const start of [224, 416, 736, 1152, 3904, 4928]) {
      const selected = entries.slice(start, start + 32).filter(([file]) => isAppObservedUnchangedHistoricalSource(file, start));
      const expected = [...reviewed, replyPage, usagePage, reviewPage, levelPage].filter(([i]) => i >= start && i < start + 32).sort(([a],[b]) => a-b);
      expect(selected.map(([file]) => [entries.findIndex(([name]) => name === file), file])).toEqual(expected);
    }
  });

  it.each([replyPage,levelPage])('binds neighboring page %i to the original signed digest', (index, file) => {
    const path = resolve(root, file);
    const native = readFileSync(path), checkpoint = readCheckpointAcceptedAuthorView(path);
    const digest = projectAppObservedUnchangedDigest(file, 416, native, checkpoint, { observed_unchanged });
    expect(entries[index]).toEqual([file, digest]);
    const changed = Buffer.from(native);
    changed[0] ^= 1;
    expect(() => projectAppObservedUnchangedDigest(file, 416, changed, checkpoint, { observed_unchanged })).toThrow();
  });

  it.each(reviewed)('restores entry %i only from complete matching live and checkpoint images', (index, file) => {
    const start = index - index % 32, path = resolve(root, file);
    const native = readFileSync(path), checkpoint = readCheckpointAcceptedAuthorView(path);
    const change = membershipLiveAuditProof.sourceChanges.find(row => row.file === file);
    const original = index === 230 ? projectReviewedRouteTailReportSource(file, checkpoint)
      : index === 436 ? reverseMembershipAuditInput(Buffer.from(projectAdminLegacyOperationsPredecessor(file,decodeMembershipAuditBytes(checkpoint))), change!, change!.dated!)
      : Buffer.from(projectMigrationMergeInput(file, decodeMembershipAuditBytes(checkpoint)));
    const project = (live: Uint8Array, accepted: Uint8Array, catalog = observed_unchanged, chunk = start) =>
      projectAppObservedUnchangedDigest(file, chunk, live, accepted, { observed_unchanged: catalog });
    expect(Buffer.from(native).equals(Buffer.from(checkpoint))).toBe(true);
    expect(entries[index]).toEqual([file, sha(original)]);
    expect(sha(native)).not.toBe(sha(original));
    expect(project(native, checkpoint)).toBe(sha(original));
    const corrupt = Buffer.from(native);
    corrupt[0] ^= 1;
    expect(() => project(native, corrupt)).toThrow('native and checkpoint images differ');
    expect(() => project(corrupt, checkpoint)).toThrow('native and checkpoint images differ');
    for (const drift of [original, corrupt, native.subarray(1), Buffer.concat([native, Buffer.from('\n')])])
      expect(() => project(drift, drift)).toThrow('complete current source differs');
    expect(() => project(native, checkpoint, { ...observed_unchanged, [file]: sha(native) })).toThrow('original proof inventory differs');
    expect(() => project(native, checkpoint, observed_unchanged, start + 32)).toThrow('file not in exact chunk scope');
    expect(isAppObservedUnchangedHistoricalSource('./' + file, start)).toBe(false);
  });
});

it('restores the exact legacy runtime page at index 471 without accepting the old file as current', () => {
  const file='view/admin-ts/src/pages/operations/LegacyRuntimeHistory.vue', path=resolve(root,file);
  const native=readFileSync(path), checkpoint=readCheckpointAcceptedAuthorView(path);
  const project=(live:Uint8Array,accepted:Uint8Array)=>projectAppObservedUnchangedDigest(file,448,live,accepted,{observed_unchanged});
  const original=Buffer.from(projectAdminLegacyOperationsPredecessor(file,decodeMembershipAuditBytes(native)));
  expect(original.byteLength).toBe(14236);
  expect(entries[471]).toEqual([file,sha(original)]);
  expect(sha(native)).not.toBe(sha(original));
  expect(project(native,checkpoint)).toBe(sha(original));
  const changed=Buffer.from(native);
  changed[100]^=1;
  expect(()=>project(native,changed)).toThrow('native and checkpoint images differ');
  for(const wrong of [original,changed,native.subarray(1),Buffer.concat([native,Buffer.from('\n')])])
    expect(()=>project(wrong,wrong)).toThrow('complete current source differs');
  expect(isAppObservedUnchangedHistoricalSource(file,480)).toBe(false);
});

it('restores the exact city delivery page at index 500 without accepting the old file as current', () => {
  const file='view/admin-ts/src/pages/setting/CityDeliveryRecords.vue', path=resolve(root,file);
  const native=readFileSync(path), checkpoint=readCheckpointAcceptedAuthorView(path);
  const project=(live:Uint8Array,accepted:Uint8Array)=>projectAppObservedUnchangedDigest(file,480,live,accepted,{observed_unchanged});
  const original=Buffer.from(projectAdminLegacyOperationsPredecessor(file,decodeMembershipAuditBytes(native)));
  expect(original.byteLength).toBe(29420);
  expect(entries[500]).toEqual([file,sha(original)]);
  expect(sha(native)).not.toBe(sha(original));
  expect(project(native,checkpoint)).toBe(sha(original));
  const changed=Buffer.from(native);
  changed[100]^=1;
  expect(()=>project(native,changed)).toThrow('native and checkpoint images differ');
  for(const wrong of [original,changed,native.subarray(1),Buffer.concat([native,Buffer.from('\n')])])
    expect(()=>project(wrong,wrong)).toThrow('complete current source differs');
  expect(isAppObservedUnchangedHistoricalSource(file,512)).toBe(false);
});

it('restores the exact city delivery service at index 3105 without accepting the old file as current', () => {
  const file='workers-ts/src/services/admin/AdminCityDeliveryRecordService.ts', path=resolve(root,file);
  const native=readFileSync(path), checkpoint=readCheckpointAcceptedAuthorView(path);
  const project=(live:Uint8Array,accepted:Uint8Array)=>projectAppObservedUnchangedDigest(file,3104,live,accepted,{observed_unchanged});
  const original=Buffer.from(projectAdminLegacyOperationsPredecessor(file,decodeMembershipAuditBytes(native)));
  expect(original.byteLength).toBe(11790);
  expect(entries[3105]).toEqual([file,sha(original)]);
  expect(sha(native)).not.toBe(sha(original));
  expect(project(native,checkpoint)).toBe(sha(original));
  const changed=Buffer.from(native);
  changed[100]^=1;
  expect(()=>project(native,changed)).toThrow('native and checkpoint images differ');
  for(const wrong of [original,changed,native.subarray(1),Buffer.concat([native,Buffer.from('\n')])])
    expect(()=>project(wrong,wrong)).toThrow('complete current source differs');
  expect(isAppObservedUnchangedHistoricalSource(file,3136)).toBe(false);
});

it('restores the exact system log page at index 543 without accepting the old file as current', () => {
  const file='view/admin-ts/src/pages/system/LogList.vue', path=resolve(root,file);
  const native=readFileSync(path), checkpoint=readCheckpointAcceptedAuthorView(path);
  const project=(live:Uint8Array,accepted:Uint8Array)=>projectAppObservedUnchangedDigest(file,512,live,accepted,{observed_unchanged});
  const original=Buffer.from(projectAdminLegacyOperationsPredecessor(file,decodeMembershipAuditBytes(native)));
  expect(original.byteLength).toBe(8996);
  expect(entries[543]).toEqual([file,sha(original)]);
  expect(sha(native)).not.toBe(sha(original));
  expect(project(native,checkpoint)).toBe(sha(original));
  const changed=Buffer.from(native);
  changed[100]^=1;
  expect(()=>project(native,changed)).toThrow('native and checkpoint images differ');
  for(const wrong of [original,changed,native.subarray(1),Buffer.concat([native,Buffer.from('\n')])])
    expect(()=>project(wrong,wrong)).toThrow('complete current source differs');
  expect(isAppObservedUnchangedHistoricalSource(file,544)).toBe(false);
});

it('restores the exact attachment library through both upload domain and storage profile edits', () => {
  const file='view/admin-ts/src/pages/system/AttachmentLibrary.vue', path=resolve(root,file);
  const native=readFileSync(path), checkpoint=readCheckpointAcceptedAuthorView(path);
  const project=(live:Uint8Array,accepted:Uint8Array)=>projectAppObservedUnchangedDigest(file,512,live,accepted,{observed_unchanged});
  expect(entries[537]).toEqual([file,project(native,checkpoint)]);
  const lines=decodeMembershipAuditBytes(native).split('\n');
  expect(lines[75]).toBe("import AttachmentDownload from '@/components/AttachmentDownload.vue';");
  expect(lines[50]).toContain("canView && permission('attachment_download.view')");
  lines.splice(75,1);
  lines.splice(50,1);
  const beforeDownload=Buffer.from(lines.join('\n'));
  expect(sha(beforeDownload)).toBe('170b23916c84e5d78d6e946a5e910cfc7c0cde5cb6bf742850f60d5c64112552');
  expect(()=>project(beforeDownload,beforeDownload)).toThrow('complete current source differs');
  const noGrant=Buffer.from(native.toString().replace('attachment_download.view','attachment.view'));
  expect(()=>project(noGrant,noGrant)).toThrow('complete current source differs');
  expect(lines[11]).toContain('<StorageInventory ');
  expect(lines[11]).toContain("permission('storage_sync.manage')");
  expect(lines[74]).toContain('import StorageInventory ');
  lines.splice(74,1);
  lines.splice(11,2);
  const beforeInventory=Buffer.from(lines.join('\n'));
  expect(sha(beforeInventory)).toBe('2341e5f5e4c665595cf6af024744eb91283f4fdc388f72680e7f390b58199073');
  expect(()=>project(beforeInventory,beforeInventory)).toThrow('complete current source differs');
  const broadened=Buffer.from(native.toString().replace('storage_sync.manage','attachment.manage'));
  expect(()=>project(broadened,broadened)).toThrow('complete current source differs');
  expect(lines[9]).toContain('<DirectStorage ');
  expect(lines[71]).toContain('import DirectStorage ');
  lines.splice(71,1);
  lines.splice(9,2);
  const beforeDirect=Buffer.from(lines.join('\n'));
  expect(sha(beforeDirect)).toBe('5c0d675e1cf37972f467599d54a9a650562df6c748a193fd1be55d520968184d');
  expect(()=>project(beforeDirect,beforeDirect)).toThrow('complete current source differs');
  expect(lines[11]).toContain('<UploadOrigin ');
  expect(lines[71]).toContain('import UploadOrigin ');
  lines.splice(71,1);
  lines.splice(11,1);
  const previous=Buffer.from(lines.join('\n'));
  expect(sha(previous)).toBe('87b4adb2e9ed748909a121d85bf83b0e1e8985d9bc19188829ea36f106e36d6b');
  const changed=Buffer.from(native.toString().replace('upload_origin.manage','attachment.manage'));
  expect(()=>project(native,changed)).toThrow('native and checkpoint images differ');
  for (const wrong of [previous,changed,native.subarray(1)])
    expect(()=>project(wrong,wrong)).toThrow('complete current source differs');
});

it('recovers the exact signed customer service page and rejects edits to the review entry', () => {
  const file=reviewPage[1], path=resolve(root,file);
  const native=readFileSync(path), checkpoint=readCheckpointAcceptedAuthorView(path);
  const project=(live:Uint8Array,accepted:Uint8Array)=>projectAppObservedUnchangedDigest(file,416,live,accepted,{observed_unchanged});
  const original=Buffer.from(projectAdminLegacyOperationsPredecessor(file,decodeMembershipAuditBytes(native)));
  expect(entries[440]).toEqual([file,sha(original)]);
  expect(project(native,checkpoint)).toBe(sha(original));
  const edited=Buffer.from(native.toString().replace('mayReviewService(false)','true'));
  expect(()=>project(native,edited)).toThrow('native and checkpoint images differ');
  for(const wrong of [edited,original,native.subarray(1)])
    expect(()=>project(wrong,wrong)).toThrow('complete current source differs');
  expect(isAppObservedUnchangedHistoricalSource(file,448)).toBe(false);
});

it('restores the exact point record page at 457 and rejects unreviewed source changes', () => {
  const file = 'view/admin-ts/src/pages/marketing/IntegralLog.vue', path = resolve(root, file);
  const native = readFileSync(path), checkpoint = readCheckpointAcceptedAuthorView(path);
  const project = (bytes: Uint8Array) => projectAppObservedUnchangedDigest(file,448,bytes,checkpoint,{observed_unchanged});
  expect(entries[457]).toEqual([file, '287b8b9b716c046e8ecc981499d030af67fc39a25c162a88617e0337fde76950']);
  expect(project(native)).toBe(entries[457][1]);
  expect(() => project(Buffer.concat([native,Buffer.from(' ')]))).toThrow();
});

it.each([800,821,822,3384,45,534,961,972,1020,1041,2497,2526,3700,3704,3707,475,1578,1568,1569,1570,1573,1576,1580,1581,1582,1585,1587,1589,1591,1596])('binds the Kefu, store and supplier login sources and their exact App neighbors at %i', index=>{
  const [file,digest]=entries[index];
  const path=resolve(root,file), start=index-index%32;
  const native=readFileSync(path), checkpoint=readCheckpointAcceptedAuthorView(path);
  const project=(live:Uint8Array,accepted:Uint8Array)=>projectAppObservedUnchangedDigest(file,start,live,accepted,{observed_unchanged});
  expect(project(native,checkpoint)).toBe(digest);
  expect(()=>project(native.subarray(1),checkpoint)).toThrow();
  expect(()=>project(native,checkpoint.subarray(1))).toThrow();
  expect(()=>project(native.subarray(1),checkpoint.subarray(1))).toThrow();
  if(index===821 || index===822 || index===475 || index===1568) {
    expect(sha(native)).not.toBe(sha(checkpoint));
    expect(()=>project(native,native)).toThrow();
    expect(()=>project(checkpoint,checkpoint)).toThrow();
  }
});
