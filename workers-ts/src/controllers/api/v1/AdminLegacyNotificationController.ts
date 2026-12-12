import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import type { Context } from 'hono';
import type { AppVariables, Env } from '@/env';
import type { DbClient } from '@/lib/di';
import { systemNotification as catalog } from '@/models/schema';
import { notificationStamp, notificationTag } from '@/services/admin/AdminLegacyNotificationWrite';
import { adminReadSnapshot } from '@/services/admin/AdminReadSnapshot';
import { adminAuthorityWriteError, loadAdminAuthorityReadActor } from '@/services/admin/AdminAuthorityWriteService';
import { NotFoundException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

type C = Context<{ Bindings: Env; Variables: AppVariables }>;

// Marks are not unique. The legacy catalog consists of system_notification
// rows, independently of any provider template and delivery records.
const summary = {
  id: catalog.id, mark: catalog.mark, type: catalog.type, name: catalog.name, title: catalog.title,
  is_system: catalog.isSystem, is_app: catalog.isApp, is_wechat: catalog.isWechat,
  is_routine: catalog.isRoutine, is_sms: catalog.isSms, is_ent_wechat: catalog.isEntWechat,
};
const detail = {
  ...summary, system_title: catalog.systemTitle, system_text: catalog.systemText, app_id: catalog.appId,
  wechat_id: catalog.wechatId, routine_id: catalog.routineId, sms_id: catalog.smsId, sms_text: catalog.smsText,
  ent_wechat_text: catalog.entWechatText, variable: catalog.variable, url: catalog.url, add_time: catalog.addTime,
};

function positive(raw: string | null, max: number) {
  if (!raw || !/^[1-9][0-9]{0,9}$/u.test(raw) || Number(raw) > max)
    throw new ValidateException('消息目录参数无效');
  return Number(raw);
}
function query(c: C, keys: string[]) {
  const params = new URL(c.req.url).searchParams;
  for (const key of params.keys()) if (!keys.includes(key)) throw new ValidateException('不支持的消息查询参数');
  return params;
}
function session(c: C) {
  return { id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0 };
}
function read<T>(c: C, select: (db: DbClient) => Promise<T>) {
  const actor = session(c);
  return adminReadSnapshot(c.get('container'), async ({ db }) => {
    await loadAdminAuthorityReadActor(db, actor, 'notification.view');
    return select(db);
  }).catch(adminAuthorityWriteError);
}

export async function index(c: C) {
  const params = query(c, ['type', 'page', 'limit']);
  const type = positive(params.get('type') ?? '1', 2);
  const limit = positive(params.get('limit') ?? '20', 100);
  const offset = (positive(params.get('page') ?? '1', 10001) - 1) * limit;
  if (offset > 10000) throw new ValidateException('消息目录分页越界');
  const data = await read(c, async db => {
    const filter = eq(catalog.type, type);
    const [total] = await db.select({ count: sql<number>`count(*)::int` }).from(catalog).where(filter);
    const list = await db.select(summary).from(catalog).where(filter).orderBy(asc(catalog.id)).limit(limit).offset(offset);
    if (!total || !Number.isSafeInteger(total.count) || list.length !== Math.min(limit, Math.max(0, total.count - offset)))
      throw new Error('消息目录读取不完整');
    return { list, count: total.count };
  });
  return jsonOk(c, data);
}

export async function info(c: C) {
  const params = query(c, ['id', 'type']);
  const id = positive(params.get('id'), 2147483647);
  const scope = params.has('type') ? eq(catalog.type, positive(params.get('type'), 2)) : inArray(catalog.type, [1, 2]);
  const [row] = await read(c, db => db.select({ ...detail, stamp: notificationStamp }).from(catalog).where(and(scope, eq(catalog.id, id))).limit(1));
  if (!row) throw new NotFoundException('消息定义不存在');
  const { stamp, ...data } = row;
  c.header('ETag', notificationTag(c.env.APP_KEY, session(c), stamp));
  return jsonOk(c, data);
}
