import { createHmac } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { DbClient } from '@/lib/di';
import { HttpApiException, NotFoundException, ServiceUnavailableException, ValidateException } from '@/utils/errors';
import type { AdminAuthorityActor } from './AdminAuthorityWriteService';
import { recordLegacyMutation } from './AdminLegacyMutationLog';

const max = 2147483647;
export const choices = [
  { type: 'SatisfactionIntegral', label: '积分数', template: '满足积分#分', max },
  { type: 'ConsumptionAmount', label: '消费金额', template: '消费满#元', max },
  { type: 'ConsumptionFrequency', label: '消费次数', template: '消费#次', max },
  { type: 'CumulativeAttendance', label: '累计签到', template: '累计签到#天', max: 365 },
  { type: 'InviteGoodFriends', label: '邀请好友成为下线', template: '邀请好友#人成为下线', max: 1000 },
  { type: 'InviteGoodFriendsLevel', label: '邀请好友成为会员', template: '邀请好友#人成为会员', max: 1000 },
];
export function invalid(): never { throw new ValidateException('普通等级任务参数无效'); }
function conflict(): never { throw new HttpApiException('任务、完成记录或所属等级已变化，请重新核对', 409, 409); }
export function integer(value: unknown, min = 1, ceiling = max) {
  if ((typeof value !== 'string' && typeof value !== 'number') ||
      !/^(0|[1-9]\d{0,9})$/u.test(String(value)) || Number(value) < min || Number(value) > ceiling) invalid();
  return Number(value);
}
export function plain(value: unknown) {
  if (typeof value !== 'string' || /[\p{Cc}\p{Cs}]/u.test(value) || [...value].length > 255) invalid();
  return value.trim();
}
export const initial = { task_type: choices[0].type, number: 1, sort: 0, is_show: 1, is_must: 1, illustrate: '' };
function definition(input: Record<string, unknown>) {
  const option = choices.find(x => x.type === input.task_type);
  if (!option) invalid();
  const number = integer(input.number, 1, option.max);
  return { task_type: option.type, number, sort: integer(input.sort, 0), is_show: integer(input.is_show, 0, 1),
    is_must: integer(input.is_must, 0, 1), illustrate: plain(input.illustrate),
    name: option.template.replace('#', String(number)), real_name: option.label };
}
type Row = ReturnType<typeof definition> & { id: number; level_id: number; add_time: number;
  active: number; archived: number; revision: string };
export function project({ revision: _, ...data }: Row) { return data; }

export async function requireTaskStorage(db: DbClient) {
  const [storage] = await db.execute(sql`SELECT to_regclass('public.system_user_task') IS NOT NULL
    AND to_regclass('public.user_task_finish') IS NOT NULL AS ready`);
  if (!storage?.ready) throw new ServiceUnavailableException('普通等级任务存储尚未安装');
}

export async function taskSnapshot(db: DbClient, actor: AdminAuthorityActor, key: string, levelId: number) {
  const [level] = await db.execute<{ id: number; name: string; revision: string }>(sql`
    SELECT id,name,xmin::text AS revision FROM public.system_user_level
    WHERE id=${levelId} AND mer_id=0 AND is_del=0`);
  if (!level) throw new NotFoundException('普通会员等级不存在');
  const rows = await db.execute<Row>(sql`
    SELECT t.id,t.level_id,t.add_time,t.task_type,t.number,t.sort,t.is_show,t.is_must,t.illustrate,t.name,t.real_name,
      (SELECT count(DISTINCT uid)::int FROM public.user_task_finish WHERE task_id=t.id AND status=0) AS active,
      (SELECT count(DISTINCT uid)::int FROM public.user_task_finish WHERE task_id=t.id AND status=1) AS archived,
      t.xmin::text AS revision
    FROM public.system_user_task t WHERE t.level_id=${levelId} ORDER BY t.id LIMIT 501`);
  if (rows.length > 500) throw new ServiceUnavailableException('单个等级任务超过 500 条，需要复核');
  const tasks = Array.from(rows);
  const version = createHmac('sha256', key).update(JSON.stringify(['ordinary-level-tasks-v1', actor.id,
    actor.authVersion, actor.expiresAt, level, tasks])).digest('hex');
  const visible = tasks.filter(row => row.is_show);
  const requirement = !visible.length ? 'none' : visible.some(row => !row.is_must) ? 'any' : 'all';
  return { version, level, tasks, requirement };
}

export function findTask(tasks: Row[], id: number) {
  const row = tasks.find(task => task.id === id);
  if (!row) throw new NotFoundException('普通等级任务不存在');
  return row;
}
export type Operation = 'save' | 'field' | 'show' | 'must' | 'remove';
export async function changeTask(db: DbClient, actor: AdminAuthorityActor, key: string, op: Operation,
  id: number, input: Record<string, unknown>, expected: string, method: string, path: string) {
  await requireTaskStorage(db);
  await db.execute(sql`LOCK TABLE public.system_user_level IN SHARE MODE NOWAIT`);
  await db.execute(sql`LOCK TABLE public.system_user_task IN SHARE ROW EXCLUSIVE MODE NOWAIT`);
  const levelId = op === 'save' ? integer(input.level_id) : (await db.execute<{ level_id: number }>(sql`
    SELECT level_id FROM public.system_user_task WHERE id=${id}`))[0]?.level_id;
  if (!levelId) throw new NotFoundException('普通等级任务不存在');
  const before = await taskSnapshot(db, actor, key, levelId);
  if (expected !== before.version) conflict();
  const row = id ? findTask(before.tasks, id) : undefined;
  const others = before.tasks.filter(x => x.id !== id);
  const history = before.tasks.some(x => x.active || x.archived);
  let saved: Row | undefined;
  if (op === 'remove') {
    if (history) conflict();
    const removed = await db.execute(sql`DELETE FROM public.system_user_task WHERE id=${id} AND level_id=${levelId} RETURNING id`);
    if (removed.length !== 1 || removed[0].id !== id) conflict();
  } else {
    const next = definition({ ...row, ...input });
    if (history && (!row || row.task_type !== next.task_type || row.number !== next.number ||
        row.is_must !== next.is_must || row.is_show !== next.is_show)) conflict();
    if (row) {
      if (Object.entries(next).every(([k, v]) => row[k as keyof Row] === v)) invalid();
      const updated = await db.execute(sql`UPDATE public.system_user_task SET
        task_type=${next.task_type},number=${next.number},sort=${next.sort},is_show=${next.is_show},
        is_must=${next.is_must},illustrate=${next.illustrate},name=${next.name},real_name=${next.real_name}
        WHERE id=${id} AND level_id=${levelId} RETURNING id`);
      if (updated.length !== 1 || updated[0].id !== id) conflict();
      saved = { ...row, ...next };
    } else {
      if (op !== 'save' || others.length >= 500) conflict();
      const now = Math.floor(Date.now() / 1000);
      const inserted = await db.execute(sql`INSERT INTO public.system_user_task
        (level_id,add_time,task_type,number,sort,is_show,is_must,illustrate,name,real_name)
        VALUES (${levelId},${now},${next.task_type},${next.number},${next.sort},${next.is_show},
          ${next.is_must},${next.illustrate},${next.name},${next.real_name}) RETURNING id`);
      if (inserted.length !== 1) conflict();
      id = integer(inserted[0].id);
      saved = { id, level_id: levelId, add_time: now, ...next, active: 0, archived: 0, revision: '' };
    }
  }
  const verify = async () => {
    const after = await taskSnapshot(db, actor, key, levelId);
    const changed = after.tasks.find(x => x.id === id);
    if (JSON.stringify(after.level) !== JSON.stringify(before.level) ||
        JSON.stringify(others) !== JSON.stringify(after.tasks.filter(x => x.id !== id)) ||
        (!!saved !== !!changed) || (saved && changed && JSON.stringify(project(saved)) !== JSON.stringify(project(changed))))
      conflict();
    return after.version;
  };
  const version = await verify();
  await recordLegacyMutation(db, { adminId: actor.id, type: 'level_task', page: '普通会员等级任务',
    path, method, action: `${op}:${levelId}:${id}` });
  if (await verify() !== version) conflict();
  return { id, level_id: levelId, committed: true };
}
