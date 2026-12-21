import { and, asc, desc, eq, gt, sql } from 'drizzle-orm';
import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import type { DbClient } from '@/lib/di';
import { notificationTemplate as t } from '@/models/schema';
import { adminAuthorityWriteError, loadAdminAuthorityReadActor } from '@/services/admin/AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from '@/services/admin/AdminLegacyProductReadAuthority';
import type { AdminAuthorityActor, AdminAuthorityLiveActor } from '@/services/admin/AdminAuthorityWriteService';
import { templateDeleteTag } from '@/services/admin/AdminLegacyWechatTemplateDelete';
import { editTemplateForm } from '@/services/admin/AdminLegacyWechatTemplateEdit';
import { hasAdminPermission } from '@/services/admin/AdminPermissionService';
import { adminReadSnapshot } from '@/services/admin/AdminReadSnapshot';
import { ApiErrorCode, AuthException, NotFoundException, ValidateException } from '@/utils/errors';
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

function read<T>(c: C, channel: Channel, select: (db: DbClient, actor: AdminAuthorityActor, live: AdminAuthorityLiveActor) => Promise<T>, mode: 'view' | 'form' = 'view') {
  const actor = {
    id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
  };
  return adminReadSnapshot(c.get('container'), async ({ db }) => {
    const live = await loadAdminAuthorityReadActor(db, actor, permissions[channel]);
    if (mode === 'form' && live.level !== 0 && !hasAdminPermission(live.keys, 'notification.manage'))
      throw new AuthException('无权管理通知模板', ApiErrorCode.ERR_AUTH);
    const result = await select(db, actor, live);
    await assertAdminLegacyProductReadDeadline(db, actor);
    return result;
  }).catch(adminAuthorityWriteError);
}

function create(channel: Channel) {
  return async (c: C) => {
    if (new URL(c.req.url).search) throw new ValidateException('新建模板不接受查询参数');
    // No record lookup, ID field or copied provider data. The existing local
    // editor accepts a channel string on creation, not the legacy number.
    const required = (field: string, title: string, maxlength: number) => ({
      type: 'input', field, title, value: '', props: { maxlength },
      validate: [{ required: true, whitespace: true, message: '请输入' + title }],
    });
    const form = await read(c, channel, async () => ({
      title: channel === 0 ? '添加小程序订阅模板' : '添加公众号消息模板',
      action: 'notification/save', method: 'POST',
      rules: [
        { type: 'hidden', field: 'type', value: channel === 0 ? 'routine' : 'wechat' },
        required('title', '标题', 128),
        { ...required('mark', '通知标识', 128), info: '以英文字母开头，只使用英文字母、数字、下划线、点或短横线' },
        required('tempid', '提供商模板 ID', 100),
        { type: 'input', field: 'content', title: '字段映射', value: '', props: { type: 'textarea', rows: 3, maxlength: 4000 } },
        { type: 'input', field: 'example', title: '示例', value: '', props: { type: 'textarea', rows: 2, maxlength: 300 } },
        { type: 'switch', field: 'status', title: '状态', value: 0, props: { activeValue: 1, inactiveValue: 0 } },
      ],
    }), 'form');
    return jsonOk(c, form);
  };
}

function edit(channel: Channel) {
  return async (c: C) => {
    if (new URL(c.req.url).search) throw new ValidateException('模板编辑不接受查询参数');
    const id = positive(c.req.param('id'), 2_147_483_647);
    const { form, tag } = await read(c, channel, async (db, actor, live) => ({
      form: await editTemplateForm(db, channel, id),
      tag: await templateDeleteTag(db, actor, live, c.env.APP_KEY, channel, id),
    }), 'form');
    if (tag) c.header('ETag', tag);
    return jsonOk(c, form);
  };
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
export const routineCreate = create(0), wechatCreate = create(1);
export const routineEdit = edit(0), wechatEdit = edit(1);
