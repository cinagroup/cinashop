import { expect, it } from 'vitest';
import { systemGroup } from '@/models/schema';
import { ADMIN_GROUP_METADATA_WRITER, inspectGroupMetadataWriter } from '@/migrations/adminGroupMetadataWriter';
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
