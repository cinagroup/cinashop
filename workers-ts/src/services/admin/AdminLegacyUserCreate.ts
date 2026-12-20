import { createHmac } from 'node:crypto';
import { and, eq, getTableColumns, inArray, isNull, or, sql } from 'drizzle-orm';
import type { PgTable } from 'drizzle-orm/pg-core';
import type { Container, DbClient } from '@/lib/di';
import { communityUser as community, systemConfig as config, systemLog, user } from '@/models/schema';
import { configFlag } from '@/services/activity/StoreNewcomerService';
import { isActivePhoneViolation, lockPhoneDirectory } from '@/services/out/OutUserService';
import { readRegistrationLevelStatus } from '@/services/user/RegistrationLevelActivation';
import { profileText } from '@/services/user/UserProfileInput';
import { normalizeConfigScalar } from '@/utils/config';
import { ApiErrorCode, AuthException, HttpApiException, ValidateException } from '@/utils/errors';
import { md5 } from '@/utils/jwt';
import { loadAdminAuthorityLiveActor, loadAdminAuthorityReadActor, withAdminAuthorityWriteTx,
  type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { hasAdminPermission } from './AdminPermissionService';
import { adminReadSnapshot } from './AdminReadSnapshot';

const permission = 'user_registration.manage', type = 'legacy_user_create';
const fields = ['member_func_status', 'level_activate_status', 'newcomer_status', 'first_order_status', 'register_price_status',
  'register_integral_status', 'register_money_status', 'register_coupon_status'];
const conflict = () => new HttpApiException('建档身份、请求或注册设置已变化，请重新核对', 409, 409);
const invalid = () => new ValidateException('请按建档表单提交手机号和昵称');
const sign = (key: string, data: unknown) => createHmac('sha256', key).update(JSON.stringify(data)).digest('hex');

function authorize(live: AdminAuthorityLiveActor) {
  if (live.divisionId !== 0 || (live.level !== 0 && !hasAdminPermission(live.keys, 'user.manage')))
    throw new AuthException('无权创建平台用户', ApiErrorCode.ERR_AUTH);
}

type CreateTarget = 'resource' | 'save_info';

export async function registration(db: DbClient, actor: AdminAuthorityActor, key: string, requestId: string, target: CreateTarget) {
  const rows = await db.select({ id: config.id, name: config.menuName, value: config.value, version: sql<string>`xmin::text` })
    .from(config).where(and(eq(config.isStore, 0), inArray(config.menuName, fields))).orderBy(config.id).limit(fields.length + 1);
  if (new Set(rows.map(r => r.name)).size !== rows.length) throw conflict();
  const values = Object.fromEntries(rows.map(row => [row.name, normalizeConfigScalar(row.value ?? undefined)]));
  if (Object.values(values).some(value => !/^(?:0|1|true|false|on|off|yes|no)$/iu.test(value))) throw conflict();
  const enabled = configFlag(values.newcomer_status);
  // No legacy evidence that an administrator may spend a user's registration gifts.
  // Reject the whole registration when gifts apply instead of skipping the listener.
  if (enabled && ['register_integral_status', 'register_money_status', 'register_coupon_status'].some(name => configFlag(values[name])))
    throw new HttpApiException('已开启注册赠礼，请由用户本人注册', 409, 409);
  const levelStatus = await readRegistrationLevelStatus(db);
  // Preserve the resource form and its existing receipts byte for byte.
  const purpose = target === 'save_info' ? 'admin.registration.save_info.v1' : 'admin.registration.v1';
  const revision = sign(key, [purpose, actor.id, actor.authVersion, actor.expiresAt, requestId, rows, levelStatus]);
  // Same two admission flags as loadRegistrationState, using the SQL snapshot rather than cached settings.
  return { isFirstOrder: enabled && configFlag(values.first_order_status) ? 0 : -1,
    isNewcomer: enabled && configFlag(values.register_price_status) ? 0 : -1, levelStatus, revision };
}

export function userCreateForm(container: Container, actor: AdminAuthorityActor, key: string, target: CreateTarget = 'resource') {
  return adminReadSnapshot(container, async ({ db }) => {
    authorize(await loadAdminAuthorityReadActor(db, actor, permission));
    const requestId = crypto.randomUUID();
    const policy = await registration(db, actor, key, requestId, target);
    await assertAdminLegacyProductReadDeadline(db, actor);
    return { title: '添加用户', method: 'POST', action: target === 'save_info' ? 'user/user/save' : 'user/user', level_status: policy.levelStatus,
      is_first_order: policy.isFirstOrder, is_newcomer: policy.isNewcomer, rules: [
        { field: 'request_id', type: 'hidden', value: requestId },
        { field: 'revision', type: 'hidden', value: policy.revision },
        { field: 'phone', type: 'input', title: '手机号', value: '', required: true, maxlength: 11 },
        { field: 'nickname', type: 'input', title: '昵称', value: '', required: true, maxlength: 16 },
      ] };
  });
}

// Derive the complete expected row independently of INSERT RETURNING and database triggers.
// Only compare a newly inserted identity. Do not read existing account credentials.
export function verifyRow(table: PgTable, actual: object, intended: Record<string, unknown>) {
  for (const [name, column] of Object.entries(getTableColumns(table))) {
    const expected = Object.hasOwn(intended, name) ? intended[name] : column.default ?? null;
    if (expected !== (actual as Record<string, unknown>)[name]) throw conflict();
  }
}

export async function createUser(container: Container, actor: AdminAuthorityActor, key: string, body: Record<string, unknown>,
  target: CreateTarget = 'resource') {
  const { phone, revision, request_id: requestId } = body;
  if (Object.keys(body).length !== 4 || typeof phone !== 'string' || !/^1[3-9]\d{9}$/u.test(phone)
    || typeof revision !== 'string' || !/^[a-f0-9]{64}$/u.test(revision) || typeof requestId !== 'string'
    || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(requestId)) throw invalid();
  const nickname = profileText(body.nickname, 16, '昵称', false);
  if (nickname.trim() !== nickname || /[<>\p{Cf}\p{Cs}]/u.test(nickname) || nickname.includes(phone)) throw invalid();
  const info = target === 'save_info';
  const path = (info ? '/user/user/save/request/' : '/user/user/request/') + requestId;
  const digest = info
    ? sign(key, ['admin.registration.save_info.receipt.v1', actor.id, actor.authVersion, actor.expiresAt, requestId, revision, phone, nickname])
    : sign(key, ['admin.registration.receipt.v1', actor.id, requestId, revision, phone, nickname]);
  async function receipt(tx: DbClient) {
    const rows = await tx.select({ action: systemLog.action, method: systemLog.method }).from(systemLog)
      .where(and(eq(systemLog.adminId, actor.id), eq(systemLog.type, type), eq(systemLog.path, path))).limit(2);
    if (!rows.length) return null;
    const match = /^v1:([1-9]\d{0,9}):([a-f0-9]{64})$/u.exec(rows[0].action);
    if (!match || rows.length !== 1 || rows[0].method !== 'POST' || Number(match[1]) > 2147483647 || match[2] !== digest) throw conflict();
    return Number(match[1]);
  }
  return withAdminAuthorityWriteTx(container, actor, permission, async (tx, live) => {
    authorize(live);
    const prior = await receipt(tx);
    if (prior) {
      // A removed registration may have released its phone to a new UID.
      // Never present the historical receipt as a current account.
      const [active] = await tx.select({uid:user.uid}).from(user).where(and(eq(user.uid,prior),
        eq(user.isDel,0),isNull(user.deleteTime),eq(user.phone,phone),eq(user.account,phone))).for('share',{noWait:true});
      if (!active) throw conflict();
      await assertAdminLegacyProductReadDeadline(tx, actor);
      return { uid: prior, replayed: true };
    }
    await lockPhoneDirectory(tx);
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${'user-phone:' + phone}))`);
    const identity = or(eq(user.phone, phone), eq(user.account, phone));
    if ((await tx.select({ uid: user.uid }).from(user).where(identity).limit(1)).length) throw conflict();
    await tx.execute(sql`LOCK TABLE ${config} IN SHARE MODE NOWAIT`);
    const policy = await registration(tx, actor, key, requestId, target);
    if (revision !== policy.revision) throw conflict();
    const now = Math.floor(Date.now() / 1000);
    const values = { account: phone, phone, nickname, userType: 'h5', status: 1, addTime: now,
      pwd: md5(crypto.randomUUID() + crypto.randomUUID()), isFirstOrder: policy.isFirstOrder,
      isNewcomer: policy.isNewcomer, levelStatus: policy.levelStatus };
    const [created] = await tx.insert(user).values(values).returning({ uid: user.uid });
    if (!created || created.uid < 1) throw conflict();
    const uid = created.uid;
    const profile = { type: 2, relationId: uid, nickname, avatar: '', addTime: now };
    const [linked] = await tx.insert(community).values(profile).returning({ id: community.id });
    if (!linked || linked.id < 1) throw conflict();
    await recordLegacyMutation(tx, { adminId: actor.id, type, method: 'POST', path, action: 'v1:' + uid + ':' + digest, page: '平台用户建档' });
    const matched = await tx.select({ uid: user.uid }).from(user).where(identity).limit(2);
    const [saved] = await tx.select().from(user).where(eq(user.uid, uid));
    const profiles = await tx.select().from(community).where(and(eq(community.type, 2), eq(community.relationId, uid))).limit(2);
    if (matched.length !== 1 || matched[0].uid !== uid || !saved || profiles.length !== 1 || await receipt(tx) !== uid
      || (await registration(tx, actor, key, requestId, target)).revision !== revision) throw conflict();
    verifyRow(user, saved, { uid, ...values });
    verifyRow(community, profiles[0], { id: linked.id, ...profile });
    authorize(await loadAdminAuthorityLiveActor(tx, actor, permission));
    await assertAdminLegacyProductReadDeadline(tx, actor);
    return { uid, replayed: false };
  }).catch((error: unknown) => {
    let cause: unknown = error;
    for (let depth = 0; depth < 4 && cause && typeof cause === 'object'; depth++) {
      if (isActivePhoneViolation(cause)) throw conflict();
      cause = 'cause' in cause ? cause.cause : undefined;
    }
    throw error;
  });
}
