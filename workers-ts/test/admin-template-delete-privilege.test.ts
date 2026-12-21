import { expect, it } from 'vitest';
import { notificationTemplate } from '@/models/schema';
import { ADMIN_TEMPLATE_DELETE, inspectAdminTemplateDelete } from '@/migrations/adminTemplateDelete';
import { auditRuntimeBusinessPrivileges } from '@/migrations/auditRuntimeBusinessPrivileges';
import { runtimeBusinessPrivilegePlan } from '@/migrations/runtimeBusinessPrivilegePlan';
import { financeMemoryPostgres } from './helpers/financePostgres';

it('only recognizes the explicit local template deletion delta on the Admin login', async () => {
  expect(runtimeBusinessPrivilegePlan('app').tables.notification_template).toEqual(['SELECT']);
  expect(runtimeBusinessPrivilegePlan('admin').tables.notification_template).toEqual(['SELECT','INSERT','UPDATE']);
  const f = await financeMemoryPostgres([notificationTemplate], { namespace: 'public' });
  try {
    const names = { app: 'synthetic_app', admin: 'template_writer', maintenance: 'postgres' };
    for (const [kind, profile] of [['app', ADMIN_TEMPLATE_DELETE], ['admin', 'other']] as const) {
      await expect(auditRuntimeBusinessPrivileges(f.db, kind, names, undefined, undefined, undefined, undefined, undefined,
        undefined, profile as never)).rejects.toThrow('Explicit Admin local template delete');
    }
    const check = () => inspectAdminTemplateDelete(f.db, names.admin, names.maintenance);
    await f.exec(`CREATE ROLE template_writer LOGIN NOINHERIT; CREATE ROLE another LOGIN NOINHERIT;
      GRANT SELECT,INSERT,UPDATE ON notification_template TO template_writer`);
    expect(await check()).toBe(false);
    await f.exec('GRANT DELETE ON notification_template TO template_writer');
    expect(await check()).toBe(true);
    for (const [apply, undo] of [
      ['GRANT DELETE ON notification_template TO PUBLIC', 'REVOKE DELETE ON notification_template FROM PUBLIC'],
      ['GRANT DELETE ON notification_template TO another', 'REVOKE DELETE ON notification_template FROM another'],
      ['GRANT DELETE ON notification_template TO template_writer WITH GRANT OPTION',
        'REVOKE GRANT OPTION FOR DELETE ON notification_template FROM template_writer'],
      ['GRANT TRUNCATE ON notification_template TO template_writer', 'REVOKE TRUNCATE ON notification_template FROM template_writer'],
      ['GRANT template_writer TO another', 'REVOKE template_writer FROM another'],
      ['ALTER TABLE notification_template ENABLE ROW LEVEL SECURITY', 'ALTER TABLE notification_template DISABLE ROW LEVEL SECURITY'],
      ['ALTER TABLE notification_template ALTER COLUMN mark TYPE varchar(120)', 'ALTER TABLE notification_template ALTER COLUMN mark TYPE varchar(128)'],
      ['CREATE TABLE collateral(id int REFERENCES notification_template(id) ON DELETE CASCADE)', 'DROP TABLE collateral'],
    ]) {
      await f.exec(apply);
      expect(await check(), apply).toBe(false);
      await f.exec(undo);
      expect(await check(), undo).toBe(true);
    }
    await f.exec('REVOKE DELETE ON notification_template FROM template_writer');
    expect(await check()).toBe(false);
    expect(runtimeBusinessPrivilegePlan('admin').tables.notification_template).not.toContain('DELETE');
  } finally { await f.close(); }
}, 30000);
