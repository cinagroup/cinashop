import { createHmac, timingSafeEqual } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { systemLog, systemNotification as catalog } from '@/models/schema';
import type { OrderNotificationMark } from '@/services/order/OrderNotificationAdminService';
import { ApiErrorCode, AuthException, HttpApiException, NotFoundException, ServiceUnavailableException, ValidateException } from '@/utils/errors';
import { loadAdminAuthorityLiveActor, withAdminAuthorityWriteTx,
  type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { hasAdminPermission } from './AdminPermissionService';

type MemberMark = Exclude<OrderNotificationMark, 'kefu_send_extract_application'>;
type Action = { save: Record<string, unknown> } | { id: number; status: number };
const permission = 'notification.manage';
const invalid = () => new ValidateException('站内信配置参数无效');
const conflict = () => new HttpApiException('消息定义来源冲突，请核对目录', 409, 409);
const stale = () => new HttpApiException('消息定义版本已变化，请重新读取', 412, 412);

// Keep the detail JSON unchanged. Hash even the non-editable columns and xmin
// so another channel's update or a same-value rewrite invalidates old forms.
export const notificationStamp = sql<string>`encode(sha256(convert_to(jsonb_build_array(
  ${catalog}.tableoid::text, ${catalog}.xmin::text, to_jsonb(${catalog}))::text,'UTF8')),'hex')`;
export function notificationTag(key: string, actor: AdminAuthorityActor, stamp: string) {
  if (!key || !/^[0-9a-f]{64}$/u.test(stamp)) throw new ServiceUnavailableException('消息定义版本不可用');
  const mac = createHmac('sha256', key).update(JSON.stringify([
    'admin-notification-system-v1', actor.id, actor.authVersion, actor.expiresAt, stamp,
  ])).digest('hex');
  return '"' + mac + '"';
}

// Use only bounded variables supplied to this event's in-app renderer.
// Do not admit addresses, reasons, free product text or contact data.
const order = { order_id: 32 };
const withdrawal = { extract_number: 13, date: 19 };
const tokens: Record<MemberMark, Record<string, number>> = {
  order_postage_success: order, order_deliver_success: order, order_fictitious_success: order,
  send_order_refund_no_status: { ...order, pay_price: 32 },
  order_refund: { ...order, pay_price: 32, refund_price: 32 },
  order_user_groups_success: { ...order, count: 3, pink_time: 19 },
  user_extract: withdrawal, user_balance_change: withdrawal,
};
function memberMark(mark: unknown): mark is MemberMark {
  return typeof mark === 'string' && Object.hasOwn(tokens, mark);
}

function validateText(raw: unknown, mark: MemberMark, max: number, enabled: boolean) {
  if (typeof raw !== 'string' || (enabled && !raw) || raw !== raw.trim() || [...raw].length > max ||
      /[\p{Cc}\p{Cs}<>]|:\/\/|www\.|(?:token|ticket|authorization|signature)\s*[:=]/iu.test(raw)) throw invalid();
  const variables = tokens[mark];
  let budget = 0;
  const literal = raw.replace(/\{([a-z_]+)\}/gu, (_, name: string) => {
    if (!Object.hasOwn(variables, name)) throw invalid();
    budget += variables[name];
    return '';
  });
  if (/[{}]/u.test(literal) || (max === 256 && [...literal].length + budget > max)) throw invalid();
  return raw;
}

type Parsed = { id: number; status: number } & ({ mark: MemberMark; title: string; text: string } | { mark?: never });
function parse(action: Action): Parsed {
  if ('save' in action) {
    const { id, type, mark, is_system: status } = action.save;
    if (type !== 1 || !memberMark(mark) || typeof id !== 'number' || typeof status !== 'number' ||
      Object.keys(action.save).some(k => !['id', 'type', 'mark', 'is_system', 'system_title', 'system_text'].includes(k))) throw invalid();
    const title = validateText(action.save.system_title, mark, 256, status === 1);
    const text = validateText(action.save.system_text, mark, 512, status === 1);
    return { id, status, mark, title, text };
  }
  return { id: action.id, status: action.status };
}

function authorize(live: AdminAuthorityLiveActor) {
  if (live.divisionId !== 0 || (live.level !== 0 && !hasAdminPermission(live.keys, 'notification.view')))
    throw new AuthException('缺少平台消息目录权限', ApiErrorCode.ERR_AUTH);
}

async function uniqueRow(tx: DbClient, mark: string, id: number) {
  const rows = await tx.select({
    id: catalog.id, type: catalog.type, status: catalog.isSystem, title: catalog.systemTitle, text: catalog.systemText,
    stamp: notificationStamp,
    preserved: sql<string>`encode(sha256(convert_to((to_jsonb(${catalog}) - 'is_system' - 'system_title' - 'system_text')::text,'UTF8')),'hex')`,
  }).from(catalog).where(eq(catalog.mark, mark)).limit(2).for('update', { noWait: true });
  const row = rows[0];
  if (rows.length !== 1 || row.id !== id || row.type !== 1 || ![0, 1].includes(row.status)) throw conflict();
  return row;
}

async function audit(tx: DbClient, actor: AdminAuthorityActor, save: boolean, id: number, mark: MemberMark, status: number) {
  const record = {
    type: 'notification_system', page: '/setting/notification', method: save ? 'POST' : 'PUT',
    path: '/adminapi/setting/notification/' + (save ? 'save' : 'set_status/is_system/' + status + '/' + id),
    adminId: actor.id, action: JSON.stringify({ id, mark, is_system: status }), addTime: Math.floor(Date.now() / 1000),
    storeId: 0, merchantId: 0, adminName: '', ip: '',
  };
  const [log] = await tx.insert(systemLog).values(record).returning({ id: systemLog.id });
  if (!log) throw conflict();
  await tx.execute(sql`SET CONSTRAINTS ALL IMMEDIATE`);
  const [after] = await tx.select().from(systemLog).where(eq(systemLog.id, log.id));
  if (!after || (Object.keys(record) as (keyof typeof record)[]).some(k => after[k] !== record[k])) throw conflict();
}

export function writeNotification(container: Container, actor: AdminAuthorityActor, key: string, match: string | null, action: Action) {
  if (!match) throw new HttpApiException('请先读取消息定义版本', 412, 412);
  if (!/^"[a-f0-9]{64}"$/u.test(match)) throw invalid();
  const input = parse(action);
  const { id, status } = input;
  if (!Number.isSafeInteger(id) || id < 1 || id > 2147483647 || ![0, 1].includes(status)) throw invalid();
  return withAdminAuthorityWriteTx(container, actor, permission, async (tx, live) => {
    authorize(live);
    const [ref] = await tx.select({ mark: catalog.mark }).from(catalog)
      .where(and(eq(catalog.id, id), eq(catalog.type, 1)));
    if (!ref || !memberMark(ref.mark)) throw new NotFoundException('没有可编辑的会员站内信定义');
    const mark = ref.mark;
    if (input.mark !== undefined && input.mark !== mark) throw stale();
    // Match saveOrderConfig's mark lock. The catalog has no unique mark
    // constraint; block a concurrent import from introducing another owner.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${'system-notification:' + mark}))`);
    await tx.execute(sql`LOCK TABLE ONLY public.system_notification IN SHARE ROW EXCLUSIVE MODE NOWAIT`);
    const before = await uniqueRow(tx, mark, id);
    const encoder = new TextEncoder();
    if (!timingSafeEqual(encoder.encode(match), encoder.encode(notificationTag(key, actor, before.stamp)))) throw stale();
    const save = input.mark !== undefined;
    const title = save ? input.title : before.title;
    const text = save ? input.text : before.text;
    // Disabling an imported template is safe even if its historical content
    // cannot be rendered by the restricted editor. Never republish it.
    let saved = before;
    if (!save && status === 1) {
      validateText(title, mark, 256, status === 1);
      validateText(text, mark, 512, status === 1);
    }
    if (before.status !== status || before.title !== title || before.text !== text) {
      const [changed] = await tx.update(catalog).set(save ? {
        isSystem: status, systemTitle: title, systemText: text,
      } : { isSystem: status }).where(and(eq(catalog.id, id), eq(catalog.type, 1), eq(catalog.mark, mark),
        sql`${notificationStamp} = ${before.stamp}`)).returning({ id: catalog.id });
      if (changed?.id !== id) throw conflict();
      await audit(tx, actor, save, id, mark, status);
      saved = await uniqueRow(tx, mark, id);
      if (saved.status !== status || saved.title !== title || saved.text !== text || saved.preserved !== before.preserved) throw conflict();
    }
    authorize(await loadAdminAuthorityLiveActor(tx, actor, permission));
    await assertAdminLegacyProductReadDeadline(tx, actor);
    return { data: { id, type: 1, mark, is_system: status }, tag: notificationTag(key, actor, saved.stamp) };
  });
}
