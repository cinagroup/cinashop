import { expect, it } from 'vitest';
import { liveGoods } from '@/models/schema';
import { ADMIN_LIVE_GOODS_INSERT, inspectAdminLiveGoodsInsert } from '@/migrations/adminLiveGoodsInsert';
import { auditRuntimeBusinessPrivileges } from '@/migrations/auditRuntimeBusinessPrivileges';
import { runtimeBusinessPrivilegePlan } from '@/migrations/runtimeBusinessPrivilegePlan';
import { financeMemoryPostgres } from './helpers/financePostgres';

it('accepts only direct goods insert with USAGE on the actual serial sequence',async()=>{
  expect(runtimeBusinessPrivilegePlan('admin').tables.live_goods).toEqual(['SELECT','UPDATE']);
  expect(runtimeBusinessPrivilegePlan('app').tables.live_goods).not.toContain('INSERT');
  const f=await financeMemoryPostgres([liveGoods],{namespace:'public'});
  const names={app:'draft_app',admin:'goods_writer',maintenance:'postgres'};
  try {
    for(const [kind,capability] of [['app',ADMIN_LIVE_GOODS_INSERT],['admin','other']] as const)
      await expect(auditRuntimeBusinessPrivileges(f.db,kind,names,undefined,undefined,undefined,undefined,undefined,
        undefined,undefined,undefined,capability as never)).rejects.toThrow('Explicit Admin live goods insert');
    const check=()=>inspectAdminLiveGoodsInsert(f.db,names.admin,names.maintenance);
    await f.exec(`CREATE ROLE goods_writer LOGIN NOINHERIT; CREATE ROLE other_writer LOGIN NOINHERIT;
      GRANT SELECT,UPDATE ON live_goods TO goods_writer`);
    expect(await check()).toBe(false);
    await f.exec('GRANT INSERT ON live_goods TO goods_writer');
    expect(await check()).toBe(false);
    await f.exec('GRANT USAGE ON SEQUENCE live_goods_id_seq TO goods_writer');
    expect(await check()).toBe(true);
    for(const [apply,undo] of [
      ['GRANT INSERT ON live_goods TO PUBLIC','REVOKE INSERT ON live_goods FROM PUBLIC'],
      ['GRANT INSERT ON live_goods TO other_writer','REVOKE INSERT ON live_goods FROM other_writer'],
      ['GRANT INSERT ON live_goods TO goods_writer WITH GRANT OPTION','REVOKE GRANT OPTION FOR INSERT ON live_goods FROM goods_writer'],
      ['GRANT DELETE ON live_goods TO goods_writer','REVOKE DELETE ON live_goods FROM goods_writer'],
      ['GRANT goods_writer TO other_writer','REVOKE goods_writer FROM other_writer'],
      ['GRANT SELECT ON SEQUENCE live_goods_id_seq TO goods_writer','REVOKE SELECT ON SEQUENCE live_goods_id_seq FROM goods_writer'],
      ['GRANT USAGE ON SEQUENCE live_goods_id_seq TO PUBLIC','REVOKE USAGE ON SEQUENCE live_goods_id_seq FROM PUBLIC'],
      ['ALTER TABLE live_goods ENABLE ROW LEVEL SECURITY','ALTER TABLE live_goods DISABLE ROW LEVEL SECURITY'],
      ['ALTER TABLE live_goods ALTER COLUMN price TYPE numeric(12,2)','ALTER TABLE live_goods ALTER COLUMN price TYPE numeric(10,2)'],
      ['ALTER TABLE live_goods ALTER COLUMN id SET DEFAULT 1',"ALTER TABLE live_goods ALTER COLUMN id SET DEFAULT nextval('live_goods_id_seq')"],
    ]) {
      await f.exec(apply);
      expect(await check(),apply).toBe(false);
      await f.exec(undo);
      expect(await check(),undo).toBe(true);
    }
    await f.exec('GRANT INSERT(name) ON live_goods TO other_writer');
    expect(await check()).toBe(false);
  } finally {await f.close();}
},30000);
