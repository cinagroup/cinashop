import bcrypt from 'bcryptjs';
import { createHmac } from 'node:crypto';
import { and, desc, eq, gt, inArray, sql } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { storeService as staff, user } from '@/models/schema';
import { ApiErrorCode, AuthException, HttpApiException, NotFoundException, ValidateException } from '@/utils/errors';
import { adminAuthorityWriteError, loadAdminAuthorityLiveActor, loadAdminAuthorityReadActor, withAdminAuthorityWriteTx,
  type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { existingDirectoryUser } from './AdminLegacyUserReadService';
import { hasAdminPermission } from './AdminPermissionService';
import { adminReadSnapshot } from './AdminReadSnapshot';

const directory = 'service_directory.view', manage = 'service_profile.manage';
const createGrant = 'service_account_create.manage';
const disableGrant = 'service_account_disable.manage', deleteGrant = 'service_account_delete.manage';
const invalid = () => new ValidateException('客服人员参数无效');
const conflict = () => new HttpApiException('客服资料已变化，请重新读取', 409, 409);
function authorize(live: AdminAuthorityLiveActor, task: 'list' | 'create' | 'select' | 'edit' | 'disable' | 'delete') {
  const keys = [directory, task === 'list' ? 'service.view' : 'service.manage'];
  if (task !== 'list') keys.push(manage);
  if (task === 'select' || task === 'create') keys.push('user.view');
  if (task === 'create') keys.push(createGrant);
  if (task === 'disable' || task === 'delete') keys.push(disableGrant);
  if (task === 'delete') keys.push(deleteGrant);
  if (live.divisionId !== 0 || (live.level !== 0 && !keys.every(key => hasAdminPermission(live.keys, key))))
    throw new AuthException('无权管理平台客服人员', ApiErrorCode.ERR_AUTH);
}
function number(value: string | undefined, max = 2147483647) {
  if (!value || !/^[1-9][0-9]{0,9}$/u.test(value) || Number(value) > max) throw invalid();
  return Number(value);
}
function parse(params: URLSearchParams, select: boolean) {
  const allowed = ['page', 'limit', ...(select ? ['uid'] : ['id', 'online'])];
  for (const key of params.keys()) if (!allowed.includes(key) || params.getAll(key).length !== 1) throw invalid();
  const page = number(params.get('page') ?? '1', 5001), limit = number(params.get('limit') ?? '20', 50);
  const offset = (page - 1) * limit, online = params.get('online');
  if (offset > 5000 || (online !== null && !['0', '1'].includes(online))) throw invalid();
  const raw = params.get(select ? 'uid' : 'id');
  return { page, limit, offset, online: online === null ? undefined : Number(online), id: raw === null ? undefined : number(raw) };
}
const person = and(gt(user.uid, 0), existingDirectoryUser(), eq(user.status, 1),
  eq(user.divisionType, 0), eq(user.divisionStatus, 0), eq(user.divisionId, 0), eq(user.agentId, 0),
  eq(user.staffId, 0), eq(user.adminid, 0), eq(user.partnerId, 0));
const platform = (deleted: 0 | 1) => and(person, gt(staff.id, 0), eq(staff.merId, 0), eq(staff.customer, 0),
  eq(staff.status, 1), eq(staff.isDel, deleted), inArray(staff.online, [0, 1]),
  sql`not exists (select 1 from store_service other where other.uid=${staff.uid}
    and other.is_del=0 and other.id<>${staff.id})`);

const active = and(platform(0), eq(staff.accountStatus, 1));
export { active as activeDirectoryStaff, person as ordinaryDirectoryUser };

// Names are shared with the transfer selector. Do not expose fallback login
// identifiers or contact information in either the directory or the form.
function name(raw: string) {
  return /^[\p{Script=Han}A-Za-z][\p{Script=Han}A-Za-z0-9·_-]{0,15}$/u.test(raw)
    && !/\d{5}|(?:微信|手机|电话|客服号|wechat|token|password|admin|secret)/iu.test(raw)
    && (raw.match(/[\d零一二三四五六七八九〇幺]/gu)?.length ?? 0) < 7 ? raw : '';
}
const display = sql<string>`case when lower(trim(${staff.nickname})) in
  (lower(trim(${staff.account})), lower(trim(${user.account})), ${staff.phone}, ${user.phone}, ${staff.uniqid})
  then '' else ${staff.nickname} end`;
const join = eq(staff.uid, user.uid);
async function subject(db: DbClient, id: number, lock: boolean, accountStatus: 0 | 1 = 1, deleted: 0 | 1 = 0) {
  const query = db.select({ id: staff.id, nickname: display, revision: sql<string>`store_service.xmin::text`,
    digest: sql<string>`encode(sha256(convert_to(to_jsonb(${staff})::text,'UTF8')),'hex')`,
    guard: sql<string>`encode(sha256(convert_to((to_jsonb(${staff}) - 'nickname')::text,'UTF8')),'hex')`,
    deletionGuard: sql<string>`encode(sha256(convert_to((to_jsonb(${staff}) - 'is_del')::text,'UTF8')),'hex')`,
    availabilityGuard: sql<string>`encode(sha256(convert_to((to_jsonb(${staff}) - 'account_status')::text,'UTF8')),'hex')`,
    ownerRevision: sql<string>`${user}.xmin::text`, online: staff.online,
  }).from(staff).innerJoin(user, join).where(and(platform(deleted), eq(staff.accountStatus, accountStatus), eq(staff.id, id)));
  const [row] = await (lock ? query.for('update', { noWait: true }) : query);
  if (!row) throw new NotFoundException('未找到可编辑的平台客服');
  return row;
}

async function lockDirectory(tx: DbClient) {
  await tx.execute(sql`LOCK TABLE ONLY public.store_service IN SHARE ROW EXCLUSIVE MODE NOWAIT`);
  await tx.execute(sql`LOCK TABLE ONLY public.store_service_record, ONLY public.kefu_visitor_session IN SHARE MODE NOWAIT`);
}

// A disabled account must not strand an assigned conversation or a live
// visitor. Do not load any chat text, visitor tokens or login identifiers.
async function checkUnassigned(tx: DbClient, id: number) {
  const [row] = await tx.execute(sql`SELECT 1 AS ready FROM public.store_service AS s
    WHERE s.id=${id} AND s.online=0 AND btrim(s.account)<>''
      AND NOT EXISTS (SELECT 1 FROM public.store_service AS other
        WHERE other.id<>s.id AND other.is_del=0 AND lower(btrim(other.account))=lower(btrim(s.account)))
      AND NOT EXISTS (SELECT 1 FROM public.store_service_record AS r WHERE r.user_id=s.uid OR r.to_uid=s.uid)
      AND NOT EXISTS (SELECT 1 FROM public.kefu_visitor_session AS v
        WHERE (v.service_id=s.id OR v.kefu_uid=s.uid) AND v.revoked_at=0
          AND v.expires_at>=extract(epoch FROM clock_timestamp()))`);
  if (row?.ready !== 1) throw conflict();
}

async function lockHistory(tx: DbClient) {
  await lockDirectory(tx);
  // Transfers also write service records, locked above.
  await tx.execute(sql`LOCK TABLE ONLY public.store_service_log, ONLY public.store_service_speechcraft,
    ONLY public.category, ONLY public.system_attachment, ONLY public.system_attachment_category IN SHARE MODE NOWAIT`);
}

async function candidate(db: DbClient, uid: number, lock: boolean) {
  // The visitor session sequence owns the upper UID range.
  if (uid >= 1_000_000_000) throw new NotFoundException('未找到可用的客服候选用户');
  const query = db.select({ revision: sql<string>`${user}.xmin::text` }).from(user)
    .where(and(person, eq(user.uid, uid),
      sql`not exists (select 1 from store_service bound where bound.uid=${user.uid})`));
  const [row] = await (lock ? query.for('update', { noWait: true }) : query);
  if (!row) throw new NotFoundException('未找到可用的客服候选用户');
  return row.revision;
}

// Historical assignments and private templates stay attached to their original
// service. Test for existence only, without loading message or template text.
async function checkUnused(tx: DbClient, id: number, status: 0 | 1 = 0) {
  await checkUnassigned(tx, id);
  const [row] = await tx.execute(sql`SELECT 1 AS ready FROM public.store_service s
    WHERE s.id=${id} AND s.account_status=${status} AND s.online=0
      AND NOT EXISTS (SELECT 1 FROM public.store_service_log m WHERE m.uid=s.uid OR m.to_uid=s.uid)
      AND NOT EXISTS (SELECT 1 FROM public.store_service_transfer t
        WHERE t.from_service_id=s.id OR t.to_service_id=s.id OR t.from_kefu_uid=s.uid
          OR t.to_kefu_uid=s.uid OR t.customer_uid=s.uid)
      AND NOT EXISTS (SELECT 1 FROM public.kefu_visitor_session v WHERE v.service_id=s.id OR v.kefu_uid=s.uid)
      AND NOT EXISTS (SELECT 1 FROM public.system_attachment a WHERE a.module_type=2 AND a.relation_id=s.id)
      AND NOT EXISTS (SELECT 1 FROM public.system_attachment_category c WHERE c.type=1 AND c.relation_id=s.id)
      AND NOT EXISTS (SELECT 1 FROM public.store_service_speechcraft a WHERE a.kefu_id=s.id)
      AND NOT EXISTS (SELECT 1 FROM public.category c WHERE c.owner_id=s.id AND c.type=0 AND c."group"=1)`);
  if (row?.ready !== 1) throw conflict();
}

export class AdminLegacyServiceDirectory {
  constructor(private readonly container: Container, private readonly actor: AdminAuthorityActor, private readonly key: string) {}

  private createVersion(uid: number, revision: string) {
    return createHmac('sha256', this.key).update('cinashop.service-create.v1\0')
      .update(JSON.stringify([this.actor.id, this.actor.authVersion, this.actor.expiresAt, uid, revision])).digest('hex');
  }

  private confirmation(uid: number | null) {
    return adminReadSnapshot(this.container, async ({ db }) => {
      authorize(await loadAdminAuthorityReadActor(db, this.actor, createGrant), 'create');
      const version = uid === null ? null : this.createVersion(uid, await candidate(db, uid, false));
      await assertAdminLegacyProductReadDeadline(db, this.actor);
      return version;
    }).catch(adminAuthorityWriteError);
  }

  async addForm(raw: string | null) {
    const uid = raw === null ? null : number(raw);
    const version = await this.confirmation(uid);
    const title = '添加平台客服';
    if (!uid) return { title, candidates: 'app/wechat/kefu/create', next: 'app/wechat/kefu/add?uid=:uid', method: 'GET' };
    return { title, action: 'app/wechat/kefu', method: 'POST', rules: [
      { type: 'hidden', field: 'version', value: version },
      { type: 'hidden', field: 'uid', value: uid },
      { type: 'input', field: 'nickname', title: '客服昵称', props: { maxlength: 16 } },
      { type: 'input', field: 'account', title: '登录账号', props: { maxlength: 32 } },
      ...['password', 'confirm_password'].map((field, i) => ({ type: 'input', field,
        title: i ? '确认密码' : '登录密码', props: { type: 'password', autocomplete: 'new-password', maxlength: 72 } })),
    ] };
  }

  async create(input: Record<string, unknown>) {
    const { account, nickname, password, version } = input;
    const uid = number(typeof input.uid === 'number' || typeof input.uid === 'string' ? String(input.uid) : undefined);
    if (Object.keys(input).some(k => !['uid', 'account', 'nickname', 'password', 'confirm_password', 'version'].includes(k))
      || typeof nickname !== 'string' || !name(nickname) || typeof account !== 'string' || !/^[A-Za-z][A-Za-z0-9_-]{3,31}$/u.test(account)
      || typeof version !== 'string' || !/^[a-f0-9]{64}$/u.test(version)
      || typeof password !== 'string' || password !== input.confirm_password || password.trim() !== password
      || /[\p{Cc}\p{Cs}]/u.test(password) || [...password].length < 12 || new TextEncoder().encode(password).length > 72)
      throw invalid();
    // Reject stale confirmations before hashing. Keep bcrypt outside the write barrier.
    if (await this.confirmation(uid) !== version) throw conflict();
    const hash = await bcrypt.hash(password, 12);
    return withAdminAuthorityWriteTx(this.container, this.actor, createGrant, async (tx, live) => {
      authorize(live, 'create');
      await lockHistory(tx);
      const revision = await candidate(tx, uid, true);
      if (this.createVersion(uid, revision) !== version) throw conflict();
      const matches = sql`lower(btrim(${staff.account}))=lower(${account})`;
      if ((await tx.select({ id: staff.id }).from(staff).where(matches).limit(1)).length) throw conflict();
      const values = { uid, nickname, account, password: hash, merId: 0, online: 0, customer: 0, status: 1,
        accountStatus: 1, isDel: 0, notify: 0, phone: '', avatar: '', uniqid: '', addTime: Math.floor(Date.now() / 1000) };
      const [saved] = await tx.insert(staff).values(values).returning({ id: staff.id });
      if (!saved || saved.id <= 0) throw conflict();
      const { id } = saved;
      await recordLegacyMutation(tx, { adminId: this.actor.id, type: 'service_create', page: '客服人员',
        method: 'POST', path: '/adminapi/app/wechat/kefu', action: JSON.stringify({ id }) });
      const row = await subject(tx, id, true);
      const found = await tx.select().from(staff).where(sql`${matches} or ${staff.uid}=${uid}`).limit(2);
      if (row.ownerRevision !== revision || row.nickname !== nickname || found.length !== 1 || found[0].id !== id
        || (Object.keys(values) as (keyof typeof values)[]).some(k => found[0][k] !== values[k])) throw conflict();
      await checkUnused(tx, id, 1);
      authorize(await loadAdminAuthorityLiveActor(tx, this.actor, createGrant), 'create');
      await assertAdminLegacyProductReadDeadline(tx, this.actor);
      return { id };
    });
  }

  private version(row: Awaited<ReturnType<typeof subject>>) {
    return createHmac('sha256', this.key).update('cinashop.service-nickname.v1\0')
      .update(JSON.stringify([this.actor.id, row.id, row.revision, row.digest])).digest('hex');
  }

  private disableVersion(row: Awaited<ReturnType<typeof subject>>) {
    return createHmac('sha256', this.key).update('cinashop.service-disable.v1\0')
      .update(JSON.stringify([this.actor.id, this.actor.authVersion, this.actor.expiresAt,
        row.id, row.revision, row.digest, row.ownerRevision])).digest('hex');
  }

  private deleteVersion(row: Awaited<ReturnType<typeof subject>>) {
    return createHmac('sha256', this.key).update('cinashop.service-delete.v1\0')
      .update(JSON.stringify([this.actor.id, this.actor.authVersion, this.actor.expiresAt,
        row.id, row.revision, row.digest, row.ownerRevision])).digest('hex');
  }

  deleteForm(raw: string | undefined) {
    const id = number(raw);
    return adminReadSnapshot(this.container, async ({ db }) => {
      authorize(await loadAdminAuthorityReadActor(db, this.actor, deleteGrant), 'delete');
      const row = await subject(db, id, false, 0);
      await checkUnused(db, id);
      await assertAdminLegacyProductReadDeadline(db, this.actor);
      return { id, method: 'DELETE', action: 'app/wechat/kefu/' + id, if_match: '"' + this.deleteVersion(row) + '"' };
    }).catch(adminAuthorityWriteError);
  }

  remove(raw: string | undefined, version: string) {
    const id = number(raw);
    if (!/^[0-9a-f]{64}$/u.test(version)) throw invalid();
    return withAdminAuthorityWriteTx(this.container, this.actor, deleteGrant, async (tx, live) => {
      authorize(live, 'delete');
      await lockHistory(tx);
      const before = await subject(tx, id, true, 0);
      if (before.online !== 0 || this.deleteVersion(before) !== version) throw conflict();
      await checkUnused(tx, id);
      const saved = await tx.update(staff).set({ isDel: 1 }).where(and(eq(staff.id, id), eq(staff.isDel, 0),
        eq(staff.online, 0), eq(staff.accountStatus, 0), sql`xmin::text=${before.revision}`)).returning({ id: staff.id });
      if (saved.length !== 1 || saved[0].id !== id) throw conflict();
      await recordLegacyMutation(tx, { adminId: this.actor.id, type: 'service_delete', page: '客服人员',
        method: 'DELETE', path: '/adminapi/app/wechat/kefu/:id', action: JSON.stringify({ id, is_del: 1 }) });
      const after = await subject(tx, id, true, 0, 1);
      if (after.deletionGuard !== before.deletionGuard || after.ownerRevision !== before.ownerRevision) throw conflict();
      await checkUnused(tx, id);
      authorize(await loadAdminAuthorityLiveActor(tx, this.actor, deleteGrant), 'delete');
      await assertAdminLegacyProductReadDeadline(tx, this.actor);
    });
  }

  disable(raw: string | undefined, version: string) {
    const id = number(raw);
    if (!/^[0-9a-f]{64}$/u.test(version)) throw invalid();
    return withAdminAuthorityWriteTx(this.container, this.actor, disableGrant, async (tx, live) => {
      authorize(live, 'disable');
      // The absence checks have no row to lock. Refuse concurrent assignment,
      // account creation or visitor issuance instead of waiting for it.
      await lockDirectory(tx);
      const before = await subject(tx, id, true);
      if (before.online !== 0 || this.disableVersion(before) !== version) throw conflict();
      await checkUnassigned(tx, id);
      const saved = await tx.update(staff).set({ accountStatus: 0 }).where(and(eq(staff.id, id),
        eq(staff.online, 0), eq(staff.accountStatus, 1), sql`xmin::text=${before.revision}`)).returning({ id: staff.id });
      if (saved.length !== 1 || saved[0].id !== id) throw conflict();
      await recordLegacyMutation(tx, { adminId: this.actor.id, type: 'service_disable', page: '客服人员',
        method: 'PUT', path: '/adminapi/app/wechat/kefu/set_status/:id/:status', action: JSON.stringify({ id, account_status: 0 }) });
      const after = await subject(tx, id, true, 0);
      if (after.availabilityGuard !== before.availabilityGuard || after.ownerRevision !== before.ownerRevision) throw conflict();
      await checkUnassigned(tx, id);
      authorize(await loadAdminAuthorityLiveActor(tx, this.actor, disableGrant), 'disable');
      await assertAdminLegacyProductReadDeadline(tx, this.actor);
    });
  }

  page(params: URLSearchParams, select: boolean) {
    const { page, limit, offset, id, online } = parse(params, select);
    return adminReadSnapshot(this.container, async ({ db }) => {
      authorize(await loadAdminAuthorityReadActor(db, this.actor, select ? manage : directory), select ? 'select' : 'list');
      const run = async () => {
        if (select) {
          // Picking an existing user does not reserve, create or reactivate a login.
          const where = and(person, id === undefined ? undefined : eq(user.uid, id),
            sql`not exists (select 1 from store_service bound where bound.uid=${user.uid})`);
          const [total] = await db.select({ count: sql<number>`count(*)::int` }).from(user).where(where);
          const rows = await db.select({ uid: user.uid, nickname: sql<string>`case when lower(trim(${user.nickname}))
            in (lower(trim(${user.account})), ${user.phone}) then '' else ${user.nickname} end` })
            .from(user).where(where).orderBy(desc(user.uid)).limit(limit).offset(offset);
          return { ...total, list: rows.map(row => ({ uid: row.uid, nickname: name(row.nickname) })) };
        }
        const where = and(active, id === undefined ? undefined : eq(staff.id, id),
          online === undefined ? undefined : eq(staff.online, online));
        const [total] = await db.select({ count: sql<number>`count(*)::int` }).from(staff).innerJoin(user, join).where(where);
        const rows = await db.select({ id: staff.id, nickname: display, online: staff.online, add_time: staff.addTime })
          .from(staff).innerJoin(user, join).where(where).orderBy(desc(staff.online), desc(staff.id)).limit(limit).offset(offset);
        return { ...total, list: rows.map(row => ({ ...row, nickname: name(row.nickname) })) };
      };
      const result = await run();
      await assertAdminLegacyProductReadDeadline(db, this.actor);
      return { ...result, page, limit };
    }).catch(adminAuthorityWriteError);
  }

  form(raw: string | undefined) {
    const id = number(raw);
    return adminReadSnapshot(this.container, async ({ db }) => {
      const live = await loadAdminAuthorityReadActor(db, this.actor, manage);
      authorize(live, 'edit');
      const row = await subject(db, id, false);
      const offer = row.online === 0 && (live.level === 0 || hasAdminPermission(live.keys, disableGrant))
        ? { account_disable: { method: 'PUT', action: 'app/wechat/kefu/set_status/' + id + '/0',
            if_match: '"' + this.disableVersion(row) + '"' } }
        : {};
      await assertAdminLegacyProductReadDeadline(db, this.actor);
      return { ...offer, title: '修改客服展示昵称 #' + id, action: 'app/wechat/kefu/' + id, method: 'PUT',
        rules: [{ type: 'hidden', field: 'version', value: this.version(row) },
          { type: 'input', field: 'nickname', title: '客服昵称', value: name(row.nickname), props: { maxlength: 16 },
            validate: [{ required: true, message: '请输入客服昵称' }] }] };
    }).catch(adminAuthorityWriteError);
  }

  update(raw: string | undefined, input: Record<string, unknown>) {
    const id = number(raw), { nickname, version } = input;
    if (Object.keys(input).some(key => !['id', 'nickname', 'version'].includes(key))
      || (Object.hasOwn(input, 'id') && input.id !== id && input.id !== raw)
      || typeof nickname !== 'string' || !name(nickname) || typeof version !== 'string' || !/^[0-9a-f]{64}$/u.test(version))
      throw invalid();
    return withAdminAuthorityWriteTx(this.container, this.actor, manage, async (tx, live) => {
      authorize(live, 'edit');
      const before = await subject(tx, id, true);
      if (this.version(before) !== version) throw conflict();
      if (before.nickname !== nickname) {
        const saved = await tx.update(staff).set({ nickname })
          .where(and(eq(staff.id, id), sql`xmin::text=${before.revision}`)).returning({ id: staff.id });
        if (saved.length !== 1 || saved[0].id !== id) throw conflict();
        await recordLegacyMutation(tx, { adminId: this.actor.id, type: 'service_nickname', page: '客服人员',
          method: 'PUT', path: '/adminapi/app/wechat/kefu/:id', action: JSON.stringify({ id }) });
        const after = await subject(tx, id, true);
        if (after.guard !== before.guard || after.nickname !== nickname) throw conflict();
      }
      authorize(await loadAdminAuthorityLiveActor(tx, this.actor, manage), 'edit');
      await assertAdminLegacyProductReadDeadline(tx, this.actor);
    });
  }
}
