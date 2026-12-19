import { createHmac } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { notificationTemplate as t, systemNotification as notice, systemLog } from '@/models/schema';
import { lockTemplateSources, templateSources } from '@/services/order/OrderNotificationAdminService';
import { ApiErrorCode, AuthException, HttpApiException, NotFoundException, ServiceUnavailableException, ValidateException } from '@/utils/errors';
import { loadAdminAuthorityLiveActor, withAdminAuthorityWriteTx,
  type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { hasAdminPermission } from './AdminPermissionService';

type Channel = 0 | 1;
const grant = (channel: Channel) => channel === 0 ? 'routine_template_delete.manage' : 'wechat_template_delete.manage';
const conflict = () => new HttpApiException('模板版本已变化、仍在使用或存在通知关联，请重新核对', 409, 409);
const enabled = (live: AdminAuthorityLiveActor, channel: Channel) => live.divisionId === 0 && (live.level === 0 ||
  [grant(channel), 'notification.manage', channel === 0 ? 'routine_template.view' : 'wechat_template.view']
    .every(key => hasAdminPermission(live.keys, key)));
function digest(key: string, actor: AdminAuthorityActor, data: unknown) {
  return createHmac('sha256', key).update(JSON.stringify(['template.delete.v1', actor.id, actor.authVersion, actor.expiresAt, data])).digest('hex');
}

async function state(db: DbClient, channel: Channel, id: number, lock = false) {
  const query = db.select({
    id: t.id, channel: t.legacyType, mark: t.mark, provider: t.tempid, status: t.status, link: t.notificationId,
    version: sql<string>`xmin::text`,
    hash: sql<string>`encode(sha256(convert_to(to_jsonb(${t})::text,'UTF8')),'hex')`,
  }).from(t).where(and(eq(t.id, id), eq(t.legacyType, channel)));
  const [row] = await (lock ? query.for('update', { noWait: true }) : query);
  if (!row) throw new NotFoundException('消息模板不存在');
  return row;
}
type Row = Awaited<ReturnType<typeof state>>;
const tag = (actor: AdminAuthorityActor, key: string, row: Row) => '"' + digest(key, actor, ['edit', row]) + '"';
const inactive = (row: Row) => row.status === 0 && ['', '0'].includes(row.link)
  && /^[a-zA-Z0-9_.-]{1,128}$/u.test(row.mark);

export async function templateDeleteTag(db: DbClient, actor: AdminAuthorityActor, live: AdminAuthorityLiveActor,
  key: string, channel: Channel, id: number) {
  if (!enabled(live, channel)) return;
  const row = await state(db, channel, id);
  return inactive(row) ? tag(actor, key, row) : undefined;
}

// Legacy imports can link by local ID, provider ID or event mark. Never
// guess membership in a malformed numeric list. Delivery history is immutable.
async function assertUnlinked(tx: DbClient, row: Row) {
  const aliases = new Set(templateSources(row.mark, row.channel));
  const links = await tx.select({ mark: notice.mark, routine: notice.routineId, wechat: notice.wechatId })
    .from(notice).limit(4097);
  if (links.length > 4096) throw conflict();
  for (const link of links) {
    if (aliases.has(link.mark.trim())) throw conflict();
    for (const ref of [link.routine, link.wechat]) {
      const raw = ref.trim();
      if (!raw || raw === '0') continue;
      if (raw === row.provider.trim() || aliases.has(raw)) throw conflict();
      if (/^[A-Za-z][A-Za-z0-9_-]*$/u.test(raw)) continue;
      if (!/^[1-9]\d{0,9}(?:,[1-9]\d{0,9})*$/u.test(raw)
        || raw.split(',').some(value => Number(value) === row.id || Number(value) > 2147483647)) throw conflict();
    }
  }
}

export function deleteWechatTemplate(container: Container, actor: AdminAuthorityActor, key: string,
  channel: Channel, id: number, version: string, requestId: string) {
  if (![0, 1].includes(channel) || !Number.isInteger(id) || id < 1 || id > 2147483647
    || !/^"[a-f0-9]{64}"$/u.test(version)
    || !/^[a-f0-9]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][a-f0-9]{3}-[0-9a-f]{12}$/u.test(requestId))
    throw new ValidateException('请提交模板删除版本和唯一请求号');
  const path = '/app/template/delete/' + requestId, type = 'template_delete', page = '删除本地消息模板';
  const action = 'v1:' + channel + ':' + id + ':' + digest(key, actor, ['delete', channel, id, requestId, version]);
  return withAdminAuthorityWriteTx(container, actor, grant(channel), async (tx, live) => {
    const check = (a: AdminAuthorityLiveActor) => {
      if (!enabled(a, channel)) throw new AuthException('无权删除此渠道的模板', ApiErrorCode.ERR_AUTH);
    };
    check(live);
    const prior = async () => {
      const rows = await tx.select().from(systemLog).where(and(eq(systemLog.adminId, actor.id),
        eq(systemLog.type, type), eq(systemLog.path, path))).limit(2);
      if (!rows.length) return false;
      const [event] = rows;
      if (rows.length !== 1 || event.action !== action || event.method !== 'DELETE' || event.page !== page
        || event.storeId || event.merchantId) throw conflict();
      return true;
    };
    const replayed = await prior();
    if (!replayed) {
      const candidate = await state(tx, channel, id);
      await lockTemplateSources(tx, candidate.mark, channel);
      const row = await state(tx, channel, id, true);
      if (candidate.mark !== row.mark || !inactive(row) || tag(actor, key, row) !== version) throw conflict();
      await tx.execute(sql`LOCK TABLE ${notice} IN SHARE MODE NOWAIT`);
      await assertUnlinked(tx, row);
      const deleted = await tx.delete(t).where(and(eq(t.id, id), eq(t.legacyType, channel), eq(t.status, 0),
        sql`xmin::text = ${row.version}`)).returning({ id: t.id });
      if (deleted.length !== 1 || deleted[0].id !== id) throw conflict();
      await recordLegacyMutation(tx, { adminId: actor.id, path, type, page, action, method: 'DELETE' });
      await assertUnlinked(tx, row);
      if (!await prior()) throw conflict();
    }
    if ((await tx.select({ id: t.id }).from(t).where(eq(t.id, id))).length) throw conflict();
    check(await loadAdminAuthorityLiveActor(tx, actor, grant(channel)));
    await assertAdminLegacyProductReadDeadline(tx, actor);
    return { id, type: channel, request_id: requestId, replayed };
  }).catch((error: unknown) => {
    let cause = error;
    for (let depth = 0; depth < 4 && cause && typeof cause === 'object'; depth++) {
      if ('code' in cause && cause.code === '42501') throw new ServiceUnavailableException('本地模板删除权限尚未就绪');
      if ('code' in cause && cause.code === '23503') throw conflict();
      cause = 'cause' in cause ? cause.cause : undefined;
    }
    throw error;
  });
}
