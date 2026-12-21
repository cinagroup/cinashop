import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { systemLog, systemUserLevel } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));
const base = '/adminapi/user/user_level/', viewer = 'level.view,level_task.view';
const full = viewer + ',level.manage,level_task.manage';
const others = ['level.view,level.manage','level_task.view','1500,1508',full + ',1500','customer',null];
const input = { id: '', level_id: 1, number: 2, sort: 0, task_type: 'ConsumptionAmount', is_show: 1, is_must: 1, illustrate: '说明' };
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async () => {
  f = await adminLegacyHttp([systemLog,systemUserLevel], [full,viewer,...others.slice(0,4) as string[]]);
  session.mockReturnValue(f.session);
  await f.exec(readFileSync(resolve(import.meta.dirname,'../src/migrations/maintenance/0211_ordinary_level_tasks.sql'),'utf8'));
},30000);
afterAll(async () => { await f?.close(); });
beforeEach(async () => {
  await f.exec('TRUNCATE system_user_level,system_user_task,user_task_finish,system_log RESTART IDENTITY');
  await f.db.insert(systemUserLevel).values([{id:1,name:'银'}, {id:2,name:'金'}, {id:3,name:'商户',merId:5}, {id:4,isDel:1}]);
});
async function call(path: string, role: string|null = full, method = 'GET', body?: unknown, headers = {}) {
  const res = await f.request(base+path,role,method,typeof body === 'string' ? body : JSON.stringify(body),headers);
  expect(res.headers.get('cache-control')).toContain('no-store');
  return res.json<{status:number;msg:string;data:{id:number;version:string;list:unknown[];count:number}}>();
}
const list = () => call('task/1');
const version = async () => (await list()).data.version;
async function write(op: string,path: string,body?: unknown, proof?: string, role = full) {
  return call(path, role, op === 'save' ? 'POST' : op === 'remove' ? 'DELETE' : 'PUT',body,
    {'if-match':'"'+(proof ?? await version())+'"','x-admin-confirmed':'level-task-'+op});
}
async function create() {
  expect(await write('save','save_task',input)).toMatchObject({status:200,data:{id:1,committed:true}});
}
it('serves ordinary forms, derives names, paginates and changes only the selected task',async () => {
  const parent = await f.db.select().from(systemUserLevel);
  expect(await call('create_task?level_id=1&id=',viewer)).toMatchObject({status:200,data:{values:{id:0,level_id:1},choices:expect.any(Array)}});
  await create();
  const first = (await list()).data;
  expect(first).toMatchObject({count:1,requirement:'all',list:[{id:1,name:'消费满2元',level_name:'银',real_name:'消费金额'}]});
  expect(await call('create_task?level_id=1&id=1')).toMatchObject({data:{values:{id:1,illustrate:'说明'}}});
  expect((await call('create_task?level_id=2&id=1')).status).not.toBe(200);
  expect((await write('save','save_task',{...input,id:1,task_type:'CumulativeAttendance',number:365})).status).toBe(200);
  expect((await write('field','set_task/1',{field:'sort',value:'10'})).status).toBe(200);
  expect((await write('must','set_task_must/1/0')).status).toBe(200);
  expect((await write('save','save_task',{...input,number:5})).status).toBe(200);
  expect(await call('task/1?page=1&limit=1')).toMatchObject({data:{count:2,requirement:'any',list:[{name:'累计签到365天',sort:10}]}});
  expect((await write('show','set_task_show/1/0')).status).toBe(200);
  expect(await call('task/1?is_show=0&name=签到')).toMatchObject({data:{count:1,requirement:'all',list:[{id:1}]}});
  expect((await write('remove','delete_task/1')).status).toBe(200);
  expect((await list()).data.list).toMatchObject([{id:2}]);
  expect(await f.db.select().from(systemUserLevel)).toEqual(parent);
  const logs = await f.db.select().from(systemLog);
  expect(logs).toHaveLength(7);
  expect(JSON.stringify(logs)).not.toContain('说明');
});
it('requires both explicit permissions and canonical platform requests',async () => {
  expect(requiredAdminPermission('HEAD',base+'task/1')).toBe('level_task.view');
  expect(requiredAdminPermission('POST',base+'set_task/1')).toBeNull();
  for (const role of others) expect((await call('task/1',role)).status).not.toBe(200);
  for (const path of ['task/01','task/3','task/4','task/1?page=1&page=2','task/1?uid=1','task/1?is_show=2'])
    expect((await call(path)).status).not.toBe(200);
  expect((await call('task/1',full,'GET',undefined,{'x-tenant-id':'1'})).status).not.toBe(200);
  expect((await write('save','save_task',input,undefined,viewer)).status).not.toBe(200);
  expect((await call('save_task',full,'POST',input)).status).not.toBe(200);
  expect((await list()).data.count).toBe(0);
});
it('rejects duplicate JSON, arbitrary edits, wrong parent, invalid thresholds and stale versions',async () => {
  const v = await version();
  for (const change of [{number:0},{task_type:'SharingTimes'},{task_type:'InviteGoodFriendsLevel',number:1001},
    {task_type:'CumulativeAttendance',number:366},{sort:-1},{number:'1e2'},{is_show:true},{uid:3},{illustrate:'a'.repeat(256)}])
    expect((await write('save','save_task',{...input,...change},v)).status).not.toBe(200);
  expect((await write('save','save_task',JSON.stringify(input).replace('{','{"id":1,'),v)).status).not.toBe(200);
  await create();
  expect((await write('save','save_task',input,v)).status).toBe(409);
  expect((await write('save','save_task',{...input,id:1,level_id:2},(await call('task/2')).data.version)).status).not.toBe(200);
  expect((await write('field','set_task/1',{field:'level_id',value:2})).status).not.toBe(200);
  expect((await write('must','set_task_must/1/0',{})).status).not.toBe(200);
  const old = await version();
  await f.exec("UPDATE system_user_level SET name='新' WHERE id=1");
  expect((await write('remove','delete_task/1',undefined,old)).status).toBe(409);
  expect(await f.db.select().from(systemLog)).toHaveLength(1);
});
it('retains historical and current achievements, suppresses identities and blocks parent deletion',async () => {
  await create();
  await f.exec('INSERT INTO user_task_finish(task_id,uid,status,add_time) VALUES (1,978652,1,5),(1,978653,0,7),(1,978653,0,9)');
  const data = (await list()).data;
  expect(data).toMatchObject({frozen:true,list:[{active:1,archived:1}]});
  expect(JSON.stringify(data)).not.toMatch(/uid|97865[23]/);
  expect((await write('show','set_task_show/1/0')).status).toBe(409);
  expect((await write('save','save_task',input)).status).toBe(409);
  await f.exec('DELETE FROM user_task_finish WHERE status=0');
  expect((await write('remove','delete_task/1')).status).toBe(409);
  expect((await write('field','set_task/1',{field:'number',value:3})).status).toBe(409);
  expect((await write('field','set_task/1',{field:'illustrate',value:'修改'})).status).toBe(200);
  await expect(f.exec('UPDATE system_user_level SET is_del=1 WHERE id=1')).rejects.toThrow();
  expect(await f.db.execute(sql`SELECT id FROM public.user_task_finish`)).toHaveLength(1);
});
it('rolls back altered task and audit together',async () => {
  await create();
  await f.exec(`CREATE FUNCTION corrupt_task() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN UPDATE system_user_task SET number=77; RETURN NEW; END $$;
    CREATE TRIGGER damage AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION corrupt_task()`);
  try {
    expect((await write('field','set_task/1',{field:'sort',value:4})).status).toBe(409);
    expect((await list()).data.list).toMatchObject([{sort:0,number:2}]);
    expect(await f.db.select().from(systemLog)).toHaveLength(1);
  } finally { await f.exec('DROP TRIGGER damage ON system_log'); }
});

it('derives every supported type and unit, with no task store fallback',async () => {
  const cases = [['SatisfactionIntegral',1,'满足积分1分'],['ConsumptionAmount',2,'消费满2元'],
    ['ConsumptionFrequency',3,'消费3次'],['CumulativeAttendance',365,'累计签到365天'],
    ['InviteGoodFriends',1000,'邀请好友1000人成为下线'],['InviteGoodFriendsLevel',1000,'邀请好友1000人成为会员']] as const;
  for (const [task_type,number] of cases)
    expect((await write('save','save_task',{...input,task_type,number})).status).toBe(200);
  expect((await list()).data.list).toMatchObject([...cases].reverse().map(([, , name]) => ({name})));
  const proof = await version();
  await f.exec('ALTER TABLE user_task_finish RENAME TO unavailable_history');
  try {
    expect((await list()).status).toBe(503);
    expect((await write('remove','delete_task/1',undefined,proof)).status).toBe(503);
  } finally { await f.exec('ALTER TABLE unavailable_history RENAME TO user_task_finish'); }
  expect((await list()).data.count).toBe(6);
});
