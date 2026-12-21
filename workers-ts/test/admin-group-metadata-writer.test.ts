import { expect, it } from 'vitest';
import { outInterface, systemGroup } from '@/models/schema';
import { ADMIN_OUT_CATALOG_WRITER, ADMIN_GROUP_AND_OUT_CATALOG_WRITERS, inspectOutCatalogWriter,
  ADMIN_CATALOG_WRITERS, ADMIN_GROUP_METADATA_WRITER, ADMIN_OUT_NAME_WRITER,
  inspectGroupMetadataWriter, inspectOutNameWriter } from '@/migrations/adminCatalogWriters';
import { auditRuntimeBusinessPrivileges } from '@/migrations/auditRuntimeBusinessPrivileges';
import { runtimeBusinessPrivilegePlan } from '@/migrations/runtimeBusinessPrivilegePlan';
import { financeMemoryPostgres } from './helpers/financePostgres';

it('keeps both default profiles unchanged and accepts only explicit Admin name and info column grants', async () => {
  for (const kind of ['app','admin'] as const) {
    const plan = runtimeBusinessPrivilegePlan(kind);
    expect(plan.tables.system_group).not.toContain('UPDATE');
    expect(plan.updateColumns.system_group ?? []).not.toContain('name');
    expect(plan.updateColumns.system_group ?? []).not.toContain('info');
  }
  const f = await financeMemoryPostgres([systemGroup], { namespace: 'public' });
  try {
    expect(f.isMemory).toBe(true);
    const names = { app: 'sample_app', admin: 'metadata_writer', maintenance: 'postgres' };
    for (const [kind, writer] of [['app',ADMIN_GROUP_METADATA_WRITER],['admin','other']] as const)
      await expect(auditRuntimeBusinessPrivileges(f.db,kind,names,undefined,undefined,undefined,undefined,undefined,writer as never))
        .rejects.toThrow('Explicit Admin group metadata writer');
    const check = () => inspectGroupMetadataWriter(f.db,names.admin,names.maintenance);
    await f.exec(`CREATE ROLE metadata_writer LOGIN NOINHERIT;
      CREATE UNIQUE INDEX IF NOT EXISTS system_group_config_name_uq ON system_group(config_name);
      GRANT SELECT,INSERT,UPDATE(id) ON system_group TO metadata_writer`);
    expect(await check()).toBe(false);
    await f.exec('GRANT UPDATE(name) ON system_group TO metadata_writer');
    expect(await check()).toBe(false);
    await f.exec('GRANT UPDATE(info) ON system_group TO metadata_writer');
    expect(await check()).toBe(true);
    for (const [grant,revoke] of [
      ['GRANT UPDATE(name) ON system_group TO PUBLIC','REVOKE UPDATE(name) ON system_group FROM PUBLIC'],
      ['GRANT UPDATE(info) ON system_group TO metadata_writer WITH GRANT OPTION','REVOKE GRANT OPTION FOR UPDATE(info) ON system_group FROM metadata_writer'],
      ['GRANT UPDATE(fields) ON system_group TO metadata_writer','REVOKE UPDATE(fields) ON system_group FROM metadata_writer'],
      ['GRANT DELETE ON system_group TO metadata_writer','REVOKE DELETE ON system_group FROM metadata_writer'],
      ['ALTER TABLE system_group ENABLE ROW LEVEL SECURITY','ALTER TABLE system_group DISABLE ROW LEVEL SECURITY'],
      ['ALTER TABLE system_group ALTER COLUMN name TYPE varchar(49)','ALTER TABLE system_group ALTER COLUMN name TYPE varchar(50)'],
    ]) {
      await f.exec(grant);
      expect(await check(),grant).toBe(false);
      await f.exec(revoke);
      expect(await check(),revoke).toBe(true);
    }
    await f.exec('GRANT UPDATE ON system_group TO metadata_writer');
    expect(await check()).toBe(false);
  } finally { await f.close(); }
},30000);

it('requires a separate non-delegable name-only writer and keeps interface keys and documents read-only', async () => {
  for (const kind of ['app','admin'] as const) {
    const plan = runtimeBusinessPrivilegePlan(kind);
    expect(plan.tables.out_interface).toEqual(['SELECT']);
    expect(plan.updateColumns.out_interface).toBeUndefined();
  }
  const f = await financeMemoryPostgres([outInterface], { namespace: 'public' });
  try {
    expect(f.isMemory).toBe(true);
    const names = { app: 'sample_app', admin: 'catalog_writer', maintenance: 'postgres' };
    for (const writer of [ADMIN_OUT_NAME_WRITER, ADMIN_CATALOG_WRITERS] as const)
      await expect(auditRuntimeBusinessPrivileges(f.db,'app',names,undefined,undefined,undefined,undefined,undefined,writer))
        .rejects.toThrow('Explicit Admin');
    const check = () => inspectOutNameWriter(f.db,names.admin,names.maintenance);
    await f.exec('CREATE ROLE catalog_writer LOGIN NOINHERIT; GRANT SELECT ON out_interface TO catalog_writer');
    expect(await check()).toBe(false);
    await f.exec('GRANT UPDATE(name) ON out_interface TO catalog_writer');
    expect(await check()).toBe(true);
    expect(await inspectGroupMetadataWriter(f.db,names.admin,names.maintenance)).toBe(false);
    for (const column of ['id','url','method','pid','is_del','request_example','return_params']) {
      await f.exec(`GRANT UPDATE(${column}) ON out_interface TO catalog_writer`);
      expect(await check(),column).toBe(false);
      await f.exec(`REVOKE UPDATE(${column}) ON out_interface FROM catalog_writer`);
      expect(await check(),column).toBe(true);
    }
    await f.exec('GRANT UPDATE(name) ON out_interface TO catalog_writer WITH GRANT OPTION');
    expect(await check()).toBe(false);
  } finally { await f.close(); }
},30000);

it('requires direct catalog insert, exact documentation columns, soft deletion and only the owned serial sequence', async () => {
  const f = await financeMemoryPostgres([outInterface], { namespace: 'public' });
  try {
    expect(f.isMemory).toBe(true);
    const names = { app:'sample_app', admin:'documents_writer', maintenance:'postgres' };
    for (const writer of [ADMIN_OUT_CATALOG_WRITER, ADMIN_GROUP_AND_OUT_CATALOG_WRITERS] as const)
      await expect(auditRuntimeBusinessPrivileges(f.db,'app',names,undefined,undefined,undefined,undefined,undefined,writer))
        .rejects.toThrow('Explicit Admin');
    const check = () => inspectOutCatalogWriter(f.db,names.admin,names.maintenance);
    await f.exec(`CREATE ROLE documents_writer LOGIN NOINHERIT;
      GRANT SELECT, INSERT, UPDATE(name,describe,request_params,return_params,request_example,return_example,error_code,is_del)
      ON out_interface TO documents_writer`);
    expect(await check()).toBe(false);
    await f.exec('GRANT USAGE ON out_interface_id_seq TO documents_writer');
    expect(await check()).toBe(true);
    expect(await inspectOutNameWriter(f.db,names.admin,names.maintenance)).toBe(false);
    for (const [change,restore] of [
      ['GRANT UPDATE(method) ON out_interface TO documents_writer','REVOKE UPDATE(method) ON out_interface FROM documents_writer'],
      ['GRANT DELETE ON out_interface TO documents_writer','REVOKE DELETE ON out_interface FROM documents_writer'],
      ['REVOKE UPDATE(is_del) ON out_interface FROM documents_writer','GRANT UPDATE(is_del) ON out_interface TO documents_writer'],
      ['GRANT SELECT ON out_interface_id_seq TO PUBLIC','REVOKE SELECT ON out_interface_id_seq FROM PUBLIC'],
      ['GRANT INSERT ON out_interface TO PUBLIC','REVOKE INSERT ON out_interface FROM PUBLIC'],
    ]) {
      await f.exec(change);
      expect(await check(),change).toBe(false);
      await f.exec(restore);
      expect(await check(),restore).toBe(true);
    }
  } finally { await f.close(); }
},30000);
