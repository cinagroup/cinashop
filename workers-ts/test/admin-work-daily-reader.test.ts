import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeChatDeleteAudit, beforeLiveInsertAudit, beforeLiveRoomGoodsAudit, beforeTemplateDeleteAudit, beforeOutCatalogAudit, beforeInterfaceNameAudit, beforeGroupMetadataAudit, beforeDeliveryAudit, beforeDailyAudit, dailyAuditFile } from './helpers/workDailyAuditPredecessor';
import { expect, it } from 'vitest';
import { workGroupChatStatistic, workGroupMsgRelation, workGroupMsgTask } from '@/models/schema';
import { ADMIN_WORK_DELIVERY_READER, ADMIN_WORK_DELIVERY_TABLES, inspectAdminWorkDeliveryReader,
  ADMIN_WORK_DAILY_READER, ADMIN_WORK_DAILY_TABLE, inspectAdminWorkDailyReader } from '@/migrations/adminWorkDailyReader';
import { auditRuntimeBusinessPrivileges } from '@/migrations/auditRuntimeBusinessPrivileges';
import { runtimeBusinessPrivilegePlan } from '@/migrations/runtimeBusinessPrivilegePlan';
import { financeMemoryPostgres } from './helpers/financePostgres';

it('keeps the base profiles unchanged and requires a bounded Admin-only daily statistics grant', async () => {
  for (const kind of ['app','admin'] as const) expect(runtimeBusinessPrivilegePlan(kind).tables[ADMIN_WORK_DAILY_TABLE]).toBeUndefined();
  const f = await financeMemoryPostgres([workGroupChatStatistic], { namespace: 'public' });
  try {
    expect(f.isMemory).toBe(true);
    const names = { app: 'daily_app', admin: 'daily_reader', maintenance: 'postgres' };
    await expect(auditRuntimeBusinessPrivileges(f.db,'app',names,undefined,undefined,undefined,ADMIN_WORK_DAILY_READER))
      .rejects.toThrow('Explicit Admin');
    await expect(auditRuntimeBusinessPrivileges(f.db,'admin',names,undefined,undefined,undefined,'other' as never))
      .rejects.toThrow('Explicit Admin');
    const check = () => inspectAdminWorkDailyReader(f.db,names.admin,names.maintenance);
    await f.exec('CREATE ROLE daily_reader LOGIN NOINHERIT');
    expect(await check()).toBe(false);
    await f.exec('GRANT SELECT ON public.work_group_chat_statistic TO daily_reader');
    expect(await check()).toBe(true);
    expect(await inspectAdminWorkDailyReader(f.db,names.admin,'other')).toBe(false);
    for (const [grant,revoke] of [
      ['GRANT SELECT ON work_group_chat_statistic TO PUBLIC','REVOKE SELECT ON work_group_chat_statistic FROM PUBLIC'],
      ['GRANT SELECT ON work_group_chat_statistic TO daily_reader WITH GRANT OPTION','REVOKE GRANT OPTION FOR SELECT ON work_group_chat_statistic FROM daily_reader'],
      ['GRANT UPDATE ON work_group_chat_statistic TO daily_reader','REVOKE UPDATE ON work_group_chat_statistic FROM daily_reader'],
      ['GRANT UPDATE(id) ON work_group_chat_statistic TO daily_reader','REVOKE UPDATE(id) ON work_group_chat_statistic FROM daily_reader'],
      ['ALTER TABLE work_group_chat_statistic ENABLE ROW LEVEL SECURITY','ALTER TABLE work_group_chat_statistic DISABLE ROW LEVEL SECURITY'],
    ]) {
      await f.exec(grant);
      expect(await check(),grant).toBe(false);
      await f.exec(revoke);
      expect(await check(),revoke).toBe(true);
    }
    await f.exec('ALTER TABLE work_group_chat_statistic ADD COLUMN unreviewed text');
    expect(await check()).toBe(false);
  } finally { await f.close(); }
},30000);

it('binds the complete predecessor audit and rejects repeated projection or edits on either side of the addon', () => {
  const raw = readFileSync(resolve(import.meta.dirname,'../..',dailyAuditFile),'utf8');
  const previous = beforeDailyAudit(dailyAuditFile,raw);
  const sha = (text: string) => createHash('sha256').update(text).digest('hex');
  expect(sha(raw)).toBe('235875a2d48a3fdccaed621e8096adb69d437a61cf271244b0757f979d57e665');
  const insert=beforeChatDeleteAudit(dailyAuditFile,raw);
  expect(sha(insert)).toBe('cb1553b247b1ae3c9393135d1dfc8edffea3ce5a8ef338ab9b52edd77fab8889');
  const room = beforeLiveInsertAudit(dailyAuditFile,raw);
  expect(sha(room)).toBe('e67e878f78070d142bdb504e6d701cff64c0dba3df4d3235cd23a4a5880f78af');
  const template = beforeLiveRoomGoodsAudit(dailyAuditFile,raw);
  expect(sha(template)).toBe('a41e29f4b54c85a6da1327e75bc430632ec8afd74bb774251870ba1009ab41af');
  const catalog = beforeTemplateDeleteAudit(dailyAuditFile, raw);
  expect(sha(catalog)).toBe('67a843e4be230a17b43013e36f986ba3ca50e5c9cd8291daef3cc17f36bb4ffa');
  const rename = beforeOutCatalogAudit(dailyAuditFile, raw);
  expect(sha(rename)).toBe('110aeb273cdfb59e1b3d1031a24ec5877f1c8046f2e471c407c9cb3bcc509522');
  const metadata = beforeInterfaceNameAudit(dailyAuditFile, raw);
  expect(sha(metadata)).toBe('9624822e3a028ac2689aecee5b91d831eb32666331d405bd910c6a58bbb79eec');
  const delivery = beforeGroupMetadataAudit(dailyAuditFile, raw);
  expect(sha(delivery)).toBe('87da85b074a2c10543b4bbfaccd22021e2dcad13cb38f8c4ee890612385a9b5a');
  const daily = beforeDeliveryAudit(dailyAuditFile, raw);
  expect(sha(daily)).toBe('44e64d4c10d1feec2e757f338026979f633b3b1508fa90f45c905d8839f1391c');
  expect(sha(previous)).toBe('058aa9f7dc02fba29d8fa4db4c34808cfdeb5c0f6cf187c3b55a455b259d68e5');
  expect(previous).not.toContain('ADMIN_WORK_DAILY_READER');
  for (const edit of [insert,raw.replace("ADMIN_WORK_CHAT_DELETE","OTHER"),room,raw.replace("ADMIN_LIVE_GOODS_INSERT","OTHER"),template,raw.replace("ADMIN_LIVE_ROOM_GOODS","OTHER"),catalog,rename,metadata,delivery,daily,previous,raw.slice(1),raw+'\n',raw.replace('verifyConnection','changed')])
    expect(() => beforeDailyAudit(dailyAuditFile,edit)).toThrow('complete current source differs');
  expect(beforeDailyAudit('other.ts',raw)).toBe(raw);
});

it('accepts only the two explicitly reviewed delivery archive reads, independent of daily statistics', async () => {
  for (const kind of ['app','admin'] as const) for (const table of ADMIN_WORK_DELIVERY_TABLES)
    expect(runtimeBusinessPrivilegePlan(kind).tables[table]).toBeUndefined();
  const f = await financeMemoryPostgres([workGroupMsgRelation,workGroupMsgTask], { namespace: 'public' });
  try {
    expect(f.isMemory).toBe(true);
    const names = { app: 'demo_app', admin: 'delivery_reader', maintenance: 'postgres' };
    await expect(auditRuntimeBusinessPrivileges(f.db,'app',names,undefined,undefined,undefined,undefined,ADMIN_WORK_DELIVERY_READER))
      .rejects.toThrow('Explicit Admin delivery');
    await expect(auditRuntimeBusinessPrivileges(f.db,'admin',names,undefined,undefined,undefined,undefined,ADMIN_WORK_DAILY_READER as never))
      .rejects.toThrow('Explicit Admin delivery');
    await f.exec('CREATE ROLE delivery_reader LOGIN NOINHERIT');
    const check = () => inspectAdminWorkDeliveryReader(f.db,names.admin,names.maintenance);
    await f.exec('GRANT SELECT ON work_group_msg_task TO delivery_reader');
    expect(await check()).toBe(false);
    await f.exec('GRANT SELECT ON work_group_msg_relation TO delivery_reader');
    expect(await check()).toBe(true);
    expect(await inspectAdminWorkDailyReader(f.db,names.admin,names.maintenance)).toBe(false);
    for (const [change,restore] of [
      ['GRANT SELECT ON work_group_msg_task TO PUBLIC','REVOKE SELECT ON work_group_msg_task FROM PUBLIC'],
      ['GRANT DELETE ON work_group_msg_relation TO delivery_reader','REVOKE DELETE ON work_group_msg_relation FROM delivery_reader'],
      ['CREATE UNIQUE INDEX wrong_key ON work_group_msg_relation(template_id,msg_id)','DROP INDEX wrong_key'],
      ['ALTER TABLE work_group_msg_task ALTER COLUMN userid TYPE varchar(63)','ALTER TABLE work_group_msg_task ALTER COLUMN userid TYPE varchar(64)'],
    ]) {
      await f.exec(change);
      expect(await check(),change).toBe(false);
      await f.exec(restore);
      expect(await check(),restore).toBe(true);
    }
  } finally { await f.close(); }
});
