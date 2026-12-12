import { and, eq, sql } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { notificationTemplate as template, systemLog } from '@/models/schema';
import { assertTemplateChannel, hasEnabledTemplateConflict, lockTemplateSources,
  prepareNotificationTemplate } from '@/services/order/OrderNotificationAdminService';
import { ApiErrorCode, AuthException, HttpApiException, NotFoundException, ValidateException } from '@/utils/errors';
import { loadAdminAuthorityLiveActor, withAdminAuthorityWriteTx,
  type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { lockTemplateEdit } from './AdminLegacyWechatTemplateEdit';
import { hasAdminPermission } from './AdminPermissionService';

type Channel = 'routine' | 'wechat';
type Row = typeof template.$inferSelect;
type Action = { body: Record<string, unknown> } | { id: number; edit: Record<string, unknown> } | { id: number; status: number };

const invalid = () => new ValidateException('消息模板参数无效');
const conflict = () => new HttpApiException('模板来源冲突或配置不完整，请核对后重试', 409, 409);

function authorize(actor: AdminAuthorityLiveActor, channel: Channel) {
  if (actor.level !== 0 && !hasAdminPermission(actor.keys, channel + '_template.view'))
    throw new AuthException('缺少渠道模板查看权限', ApiErrorCode.ERR_AUTH);
}

function input(channel: Channel, body: Record<string, unknown>) {
  const fields = ['name', 'title', 'mark', 'tempkey', 'tempid', 'type', 'status', 'content', 'example'];
  if (Object.keys(body).some(key => !fields.includes(key)) ||
      ('name' in body && 'title' in body) || ('tempkey' in body && 'mark' in body) ||
      ('type' in body && body.type !== channel)) throw invalid();
  for (const [key, value] of Object.entries(body)) {
    if (key === 'status') {
      if (typeof value !== 'boolean' && value !== 0 && value !== 1 && value !== '0' && value !== '1') throw invalid();
    } else if (typeof value !== 'string' || /[\uD800-\uDFFF]/u.test(value)) throw invalid();
  }
  if (typeof body.content === 'string' && [...body.content].length > 4000) throw invalid();
  const mark = body.tempkey === '3098' && channel === 'routine'
    ? 'order_user_groups_success' : body.tempkey ?? body.mark;
  return prepareNotificationTemplate({ type: channel, mark, title: body.title ?? body.name,
    tempid: body.tempid, content: body.content, example: body.example, status: body.status ?? 0 });
}

async function assertAvailable(tx: DbClient, row: Pick<Row, 'status' | 'mark' | 'tempid' | 'legacyType'>, id?: number) {
  if (row.status !== 1) return;
  if (!row.tempid.trim() || !row.mark.trim() || row.mark !== row.mark.trim() ||
      await hasEnabledTemplateConflict(tx, row.mark, row.legacyType, id)) throw conflict();
  assertTemplateChannel(row.mark, row.legacyType === 0 ? 'routine' : 'wechat');
}

async function create(tx: DbClient, channel: Channel, body: Record<string, unknown>) {
  const data = input(channel, body);
  await lockTemplateSources(tx, data.mark, data.legacyType);
  await assertAvailable(tx, data);
  const values = { ...data, addTime: Math.floor(Date.now() / 1000), notificationId: '0', kid: '' };
  const [created] = await tx.insert(template).values(values).returning({ id: template.id });
  if (!created || created.id <= 0) throw Error('新建模板失败');
  return { expected: { ...values, id: created.id }, changed: true };
}

async function toggle(tx: DbClient, channel: Channel, id: number, status: number) {
  if (!Number.isSafeInteger(id) || id <= 0 || id > 2147483647 || (status !== 0 && status !== 1)) throw invalid();
  const legacyType = channel === 'routine' ? 0 : 1;
  const scope = and(eq(template.id, id), eq(template.legacyType, legacyType));
  // Take the same advisory locks as notification/save before locking the row.
  const [ref] = await tx.select({ mark: template.mark }).from(template).where(scope);
  if (!ref) throw new NotFoundException('消息模板不存在');
  await lockTemplateSources(tx, ref.mark, legacyType);
  const [row] = await tx.select().from(template).where(scope).for('update', { noWait: true });
  if (!row || row.mark !== ref.mark || ![0, 1].includes(row.status)) throw conflict();
  const expected = { ...row, status };
  await assertAvailable(tx, expected, id);
  if (row.status === status) return { expected, changed: false };
  const [result] = await tx.update(template).set({ status }).where(and(scope, eq(template.status, row.status)))
    .returning({ id: template.id });
  if (result?.id !== id) throw conflict();
  return { expected, changed: true };
}

async function apply(tx: DbClient, channel: Channel, action: Action) {
  if ('body' in action) return create(tx, channel, action.body);
  if ('status' in action) return toggle(tx, channel, action.id, action.status);
  const edit = await lockTemplateEdit(tx, channel, action.id, action.edit);
  await assertAvailable(tx, edit.expected, action.id);
  await edit.save();
  return edit;
}

export function writeWechatTemplate(container: Container, actor: AdminAuthorityActor, channel: Channel, action: Action) {
  return withAdminAuthorityWriteTx(container, actor, 'notification.manage', async (tx, live) => {
    authorize(live, channel);
    const { expected, changed } = await apply(tx, channel, action);
    const { id, legacyType: type, status } = expected;
    if (changed) {
      const base = '/adminapi/app/' + (type === 0 ? 'routine' : 'wechat/template');
      const record = { adminId: actor.id, type: 'template_write', page: '消息模板',
        path: 'body' in action ? base : base + ('edit' in action ? '/:id' : '/set_status/:id/:status'),
        method: 'body' in action ? 'POST' : 'PUT',
        action: JSON.stringify({ id, type, status }), addTime: Math.floor(Date.now() / 1000) };
      const [log] = await tx.insert(systemLog).values(record).returning({ id: systemLog.id });
      if (!log) throw Error('消息模板审计写入失败');
      await tx.execute(sql`SET CONSTRAINTS ALL IMMEDIATE`);
      const [audit] = await tx.select().from(systemLog).where(eq(systemLog.id, log.id));
      if (!audit || (Object.keys(record) as (keyof typeof record)[]).some(key => audit[key] !== record[key]))
        throw Error('消息模板审计回读失败');
      const [saved] = await tx.select().from(template).where(eq(template.id, id));
      if (!saved || (Object.keys(expected) as (keyof Row)[]).some(key => saved[key] !== expected[key]))
        throw Error('消息模板回读失败');
      await assertAvailable(tx, saved, id);
    }
    authorize(await loadAdminAuthorityLiveActor(tx, actor, 'notification.manage'), channel);
    return { id, type, status };
  });
}
