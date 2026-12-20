import { createHmac } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { outAccount as account, systemLog } from '@/models/schema';
import { ApiErrorCode, ApiException, AuthException, HttpApiException, NotFoundException, ServiceUnavailableException, ValidateException } from '@/utils/errors';
import { loadAdminAuthorityLiveActor, withAdminAuthorityWriteTx, type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { hasAdminPermission } from './AdminPermissionService';
import { events, resolveTarget, testTarget, type PushEvent } from './OutPushTarget';

const grant = 'external_push.manage';
const invalid = () => new ValidateException('推送设置或账号无效');
const changed = () => new HttpApiException('账号、授权目标或操作凭据已变化，请重新核对', 409, 409);
const failed = () => new ApiException('未确认取得有效令牌，请核对目标配置', 502);
const now = () => Math.floor(Date.now() / 1000);
export interface PushContext { key: string; targets?: string }
const signature = (context: PushContext, ...values: unknown[]) =>
  createHmac('sha256', context.key).update(JSON.stringify(['out.push.v1', ...values])).digest('hex');

function allowed(live: AdminAuthorityLiveActor) {
  return live.divisionId === 0 && (live.level === 0 || live.keys.has(grant)
    && live.keys.has('external_account.manage') && hasAdminPermission(live.keys, 'external_api.manage'));
}
function authorize(live: AdminAuthorityLiveActor) {
  if (!allowed(live)) throw new AuthException('无权配置对外账号推送', ApiErrorCode.ERR_AUTH);
}

// Project presence and fingerprints only. Imported credentials and destinations
// never enter the editor or supply a target for the token request.
async function snapshot(db: DbClient, id: number, context: PushContext, lock: boolean) {
  const query = db.select({ appid: account.appid, status: account.status, enabled: account.pushOpen,
    clean: sql<boolean>`${account.pushAccount}='' AND ${account.pushPassword}=''`,
    selected: sql<string>`json_build_array(${account.userUpdatePush}<>'', ${account.orderCreatePush}<>'',
      ${account.orderPayPush}<>'', ${account.refundCreatePush}<>'', ${account.refundCancelPush}<>'')::text`,
    destinations: sql<string>`encode(sha256(convert_to((to_jsonb(${account}) - 'push_open')::text,'UTF8')),'hex')`,
    fixed: sql<string>`encode(sha256(convert_to((to_jsonb(${account}) - 'push_open' - 'push_token_url'
      - 'user_update_push' - 'order_create_push' - 'order_pay_push' - 'refund_create_push' - 'refund_cancel_push')::text,'UTF8')),'hex')`,
    version: sql<string>`xmin::text || ':' || encode(sha256(convert_to(to_jsonb(${account})::text,'UTF8')),'hex')`,
  }).from(account).where(and(eq(account.id, id), eq(account.isDel, 0)));
  const [row] = await (lock ? query.for('update', { noWait: true }) : query);
  if (!row) throw new NotFoundException('对外账号不存在');
  if (![0, 1].includes(row.enabled) || ![1, 2].includes(row.status)) throw changed();
  const target = row.clean && row.status === 1 ? resolveTarget(context.targets, id, row.appid) : undefined;
  const flags = JSON.parse(row.selected) as boolean[];
  return { ...row, target, available: events.filter(name => target?.callbacks[name]),
    selectedEvents: events.filter((_, index) => flags[index]) };
}

type State = Awaited<ReturnType<typeof snapshot>>;
function revision(context: PushContext, row: State, id: number, request: string, expires: number) {
  return signature(context, 'editor', id, request, expires, row.version, row.target);
}

export async function pushEditor(db: DbClient, id: number, actor: AdminAuthorityActor, live: AdminAuthorityLiveActor, context: PushContext) {
  if (!allowed(live)) return;
  const row = await snapshot(db, id, context, false);
  const request_id = crypto.randomUUID(), expires_at = Math.min(actor.expiresAt, now() + 600);
  return { request_id, expires_at, revision: revision(context, row, id, request_id, expires_at),
    push_open: row.enabled, available: row.available, selected: row.selectedEvents, delivery_active: false };
}

function parse(body: Record<string, unknown>, pathId?: number) {
  const { id, request_id, expires_at, revision, push_open, events: selected } = body;
  if (typeof id !== 'number' || !Number.isInteger(id) || id < 1 || id > 2147483647
    || typeof request_id !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(request_id)
    || typeof expires_at !== 'number' || !Number.isSafeInteger(expires_at) || expires_at < 1
    || typeof revision !== 'string' || !/^[a-f0-9]{64}$/u.test(revision)) throw invalid();
  const base = { id, request_id, expires_at, revision };
  if (pathId === undefined) {
    if (Object.keys(body).length !== 4) throw invalid();
    return { ...base, operation: 'probe' as const };
  }
  if (pathId !== id || Object.keys(body).length !== 6 || push_open !== 0 && push_open !== 1
    || !Array.isArray(selected) || selected.length > events.length || new Set(selected).size !== selected.length
    || selected.some(name => !events.includes(name)) || Boolean(push_open) !== Boolean(selected.length)) throw invalid();
  return { ...base, operation: 'save' as const, push_open, names: events.filter(name => selected.includes(name)) };
}

export async function configurePush(container: Container, actor: AdminAuthorityActor, context: PushContext,
  body: Record<string, unknown>, pathId?: number) {
  const input = parse(body, pathId);
  const { id, request_id, expires_at } = input;
  const path = '/setting/system_out/push/' + request_id;
  const proof = (phase: string, ...parts: unknown[]) =>
    signature(context, phase, id, request_id, expires_at, input.revision, ...parts);

  async function transaction<T>(run: (db: DbClient, row: State) => Promise<T>) {
    return withAdminAuthorityWriteTx(container, actor, grant, async (db, live) => {
      authorize(live);
      const [tables] = await db.execute(sql`SELECT count(*)=2 AS ready FROM pg_catalog.pg_class
        WHERE relnamespace='public'::regnamespace AND relname IN ('out_account','system_log')
        AND relkind='r' AND relpersistence='p' AND NOT relrowsecurity AND NOT relforcerowsecurity
        AND NOT relhassubclass AND has_table_privilege(oid,'SELECT') AND to_regclass(quote_ident(relname))=oid`);
      if (tables?.ready !== true) throw new ServiceUnavailableException('无法完整核对推送设置和审计记录');
      const result = await run(db, await snapshot(db, id, context, true));
      authorize(await loadAdminAuthorityLiveActor(db, actor, grant));
      await assertAdminLegacyProductReadDeadline(db, actor);
      return result;
    });
  }
  const current = (row: State) => {
    if (expires_at <= now() || input.revision !== revision(context, row, id, request_id, expires_at)) throw changed();
  };
  type Phase = 'claim' | 'probe' | 'save';
  const meta = (phase: Phase) => ({ adminId: actor.id, path, type: 'out_push_' + phase,
    page: phase === 'save' ? '设置对外推送接口' : '测试对外推送令牌', method: phase === 'save' ? 'PUT' : 'POST' });
  async function find(db: DbClient, phase: Phase) {
    const event = meta(phase);
    const rows = await db.select().from(systemLog).where(and(eq(systemLog.path, path),
      eq(systemLog.type, event.type), eq(systemLog.adminId, actor.id))).limit(2);
    if (!rows.length) return null;
    const log = rows[0];
    if (rows.length !== 1 || log.page !== event.page || log.method !== event.method || log.ip || log.adminName
      || log.storeId || log.merchantId || !/^[a-f0-9]{64}$/u.test(log.action)) throw changed();
    return log.action;
  }
  async function note(db: DbClient, phase: Phase, action: string) {
    await recordLegacyMutation(db, { ...meta(phase), action });
    if (await find(db, phase) !== action) throw changed();
  }
  if (input.operation === 'probe') {
    // Commit the claim before external I/O. An ambiguous attempt cannot be
    // reissued by retrying this request, even if the outcome could not be logged.
    const target = await transaction(async (db, row) => {
      current(row);
      if (!row.target) throw new ServiceUnavailableException('账号未配置可用的推送目标');
      const prior = await find(db, 'claim');
      if (prior) {
        if (prior !== proof('claim')) throw changed();
        const result = await find(db, 'probe');
        if (result === proof('probe', false)) throw failed();
        if (result !== proof('probe', true)) throw changed();
        return;
      }
      if (await find(db, 'probe')) throw changed();
      await note(db, 'claim', proof('claim'));
      current(await snapshot(db, id, context, true));
      return row.target;
    });
    if (target) {
      const success = await testTarget(target);
      await transaction(async (db, row) => {
        current(row);
        if (await find(db, 'claim') !== proof('claim') || await find(db, 'probe')) throw changed();
        await note(db, 'probe', proof('probe', success));
        current(await snapshot(db, id, context, true));
      });
      if (!success) throw failed();
    }
    return { id, request_id, verified: true, replayed: !target };
  }

  const { push_open, names } = input;
  return transaction(async (db, row) => {
    const saved = await find(db, 'save');
    const digest = (state: State) => proof('save', push_open, names, state.version);
    if (saved) {
      if (saved !== digest(row)) throw changed();
    } else {
      current(row);
      let values: Partial<typeof account.$inferInsert> = { pushOpen: push_open };
      if (push_open) {
        const target = row.target;
        if (!target || names.some(name => !row.available.includes(name))
          || await find(db, 'claim') !== proof('claim') || await find(db, 'probe') !== proof('probe', true)) throw changed();
        const address = (key: PushEvent) => names.includes(key) ? target.callbacks[key]! : '';
        values = { ...values, pushTokenUrl: target.token_url, userUpdatePush: address('user_update_push'),
          orderCreatePush: address('order_create_push'), orderPayPush: address('order_pay_push'),
          refundCreatePush: address('refund_create_push'), refundCancelPush: address('refund_cancel_push') };
      }
      const [written] = await db.update(account).set(values).where(and(eq(account.id, id), eq(account.isDel, 0)))
        .returning({ id: account.id, matches: push_open ? sql<boolean>`
          push_token_url=${values.pushTokenUrl} AND user_update_push=${values.userUpdatePush}
          AND order_create_push=${values.orderCreatePush} AND order_pay_push=${values.orderPayPush}
          AND refund_create_push=${values.refundCreatePush} AND refund_cancel_push=${values.refundCancelPush}` : sql<boolean>`true` });
      if (written?.id !== id || written.matches !== true) throw changed();
      const after = await snapshot(db, id, context, true);
      if (row.fixed !== after.fixed || after.enabled !== push_open || !push_open && after.destinations !== row.destinations) throw changed();
      await note(db, 'save', digest(after));
      if (after.version !== (await snapshot(db, id, context, true)).version) throw changed();
    }
    return { id, request_id, push_open, replayed: Boolean(saved), delivery_active: false };
  });
}
