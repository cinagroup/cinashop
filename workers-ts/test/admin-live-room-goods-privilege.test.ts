import { expect, it } from 'vitest';
import { liveRoomGoods } from '@/models/schema';
import { ADMIN_LIVE_ROOM_GOODS, inspectAdminLiveRoomGoods } from '@/migrations/adminLiveRoomGoods';
import { auditRuntimeBusinessPrivileges } from '@/migrations/auditRuntimeBusinessPrivileges';
import { runtimeBusinessPrivilegePlan } from '@/migrations/runtimeBusinessPrivilegePlan';
import { financeMemoryPostgres } from './helpers/financePostgres';

it('keeps room binding insertion an explicit, exact Admin delta and rejects collateral access',async()=>{
  expect(runtimeBusinessPrivilegePlan('app').tables.live_room_goods).toEqual(['SELECT']);
  expect(runtimeBusinessPrivilegePlan('admin').tables.live_room_goods).toEqual(['SELECT','DELETE']);
  const f = await financeMemoryPostgres([liveRoomGoods],{namespace:'public'});
  try {
    const names={app:'synthetic_app',admin:'room_writer',maintenance:'postgres'};
    for (const [kind,capability] of [['app',ADMIN_LIVE_ROOM_GOODS],['admin','other']] as const)
      await expect(auditRuntimeBusinessPrivileges(f.db,kind,names,undefined,undefined,undefined,undefined,undefined,
        undefined,undefined,capability as never)).rejects.toThrow('Explicit Admin live room goods');
    const check=()=>inspectAdminLiveRoomGoods(f.db,names.admin,names.maintenance);
    await f.exec(`CREATE ROLE room_writer LOGIN NOINHERIT; CREATE ROLE another LOGIN NOINHERIT;
      GRANT SELECT,DELETE ON live_room_goods TO room_writer`);
    expect(await check()).toBe(false);
    await f.exec('GRANT INSERT ON live_room_goods TO room_writer');
    expect(await check()).toBe(true);
    for(const [apply,undo] of [
      ['GRANT INSERT ON live_room_goods TO PUBLIC','REVOKE INSERT ON live_room_goods FROM PUBLIC'],
      ['GRANT INSERT ON live_room_goods TO another','REVOKE INSERT ON live_room_goods FROM another'],
      ['GRANT INSERT ON live_room_goods TO room_writer WITH GRANT OPTION','REVOKE GRANT OPTION FOR INSERT ON live_room_goods FROM room_writer'],
      ['GRANT UPDATE ON live_room_goods TO room_writer','REVOKE UPDATE ON live_room_goods FROM room_writer'],
      ['GRANT room_writer TO another','REVOKE room_writer FROM another'],
      ['ALTER TABLE live_room_goods ENABLE ROW LEVEL SECURITY','ALTER TABLE live_room_goods DISABLE ROW LEVEL SECURITY'],
      ['ALTER TABLE live_room_goods ALTER COLUMN live_goods_id TYPE bigint','ALTER TABLE live_room_goods ALTER COLUMN live_goods_id TYPE integer'],
    ]) {
      await f.exec(apply);
      expect(await check(),apply).toBe(false);
      await f.exec(undo);
      expect(await check(),undo).toBe(true);
    }
    await f.exec('GRANT INSERT(live_goods_id) ON live_room_goods TO another');
    expect(await check()).toBe(false);
  } finally {await f.close();}
},30000);
