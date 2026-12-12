import { and, asc, desc, eq, gt, sql } from 'drizzle-orm';
import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import type { DbClient } from '@/lib/di';
import { notificationTemplate as t } from '@/models/schema';
import { adminAuthorityWriteError, loadAdminAuthorityReadActor } from '@/services/admin/AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from '@/services/admin/AdminLegacyProductReadAuthority';
import { adminReadSnapshot } from '@/services/admin/AdminReadSnapshot';
import { NotFoundException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

type C = Context<AppHonoEnv>;
type Channel = 0 | 1;
const permissions = ['routine_template.view', 'wechat_template.view'] as const;
// The importer maps template_message.type to legacy_type. The text type can
// still be the default "wechat" even for imported Mini Program templates.
const scope = (channel: Channel) => and(eq(t.legacyType, channel), gt(t.id, 0));
const fields = {
  id: t.id, type: t.legacyType, tempkey: t.mark, name: t.title, status: t.status,
  tempid_configured: sql<boolean>`${t.tempid} ~ '[^[:space:]]'`,
};

function positive(raw: string | undefined, max: number) {
  if (!raw || !/^[1-9][0-9]{0,9}$/u.test(raw) || Number(raw) > max)
    throw new ValidateException('消息模板编号或分页参数无效');
  return Number(raw);
}

function read<T>(c: C, channel: Channel, select: (db: DbClient) => Promise<T>) {
  const actor = {
    id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
  };
  return adminReadSnapshot(c.get('container'), async ({ db }) => {
    await loadAdminAuthorityReadActor(db, actor, permissions[channel]);
    const result = await select(db);
    await assertAdminLegacyProductReadDeadline(db, actor);
    return result;
  }).catch(adminAuthorityWriteError);
}

function list(channel: Channel) {
  return async (c: C) => {
    const query = new URL(c.req.url).searchParams;
    for (const key of query.keys()) if (key !== 'limit' && key !== 'page') throw new ValidateException('消息模板查询不支持该参数');
    const limit = positive(query.get('limit') ?? '20', 100);
    const offset = (positive(query.get('page') ?? '1', 10001) - 1) * limit;
    if (offset > 10000) throw new ValidateException('消息模板分页越界');
    const data = await read(c, channel, async db => {
      const filter = scope(channel);
      const [total] = await db.select({ count: sql<number>`count(*)::int` }).from(t).where(filter);
      const rows = await db.select(fields).from(t).where(filter).orderBy(asc(t.mark), desc(t.id)).limit(limit).offset(offset);
      if (!total || !Number.isSafeInteger(total.count) || rows.length !== Math.min(limit, Math.max(0, total.count - offset)))
        throw new Error('消息模板查询不完整');
      return { list: rows, count: total.count };
    });
    return jsonOk(c, data);
  };
}

function detail(channel: Channel) {
  return async (c: C) => {
    if (new URL(c.req.url).searchParams.size) throw new ValidateException('消息模板详情不接受查询参数');
    const id = positive(c.req.param('id'), 2_147_483_647);
    const [row] = await read(c, channel, db => db.select({ ...fields, add_time: t.addTime }).from(t)
      .where(and(scope(channel), eq(t.id, id))).limit(1));
    if (!row) throw new NotFoundException('消息模板不存在');
    return jsonOk(c, row);
  };
}

export const routineList = list(0), routineDetail = detail(0);
export const wechatList = list(1), wechatDetail = detail(1);
