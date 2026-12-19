import { createHmac } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { and, eq, getTableColumns, ne, sql } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { systemAdmin, systemLog, systemStore, systemStoreStaff as staff } from '@/models/schema';
import { ApiErrorCode, ApiException, AuthException, HttpApiException, NotFoundException,
  ServiceUnavailableException, ValidateException } from '@/utils/errors';
import { loadAdminAuthorityLiveActor, loadAdminAuthorityReadActor, withAdminAuthorityWriteTx,
  type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { hasAdminPermission } from './AdminPermissionService';
import { adminReadSnapshot } from './AdminReadSnapshot';

const grant = 'store_account.manage', page = '门店重置账号密码', type = 'store_admin_reset';
const conflict = () => new HttpApiException('门店账号、表单或操作记录已变化，请重新核对', 409, 409);
const accountPattern = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{2,49}$/u;
function safeFailure(error: unknown): never {
  // Driver errors can include bound account and bcrypt parameters.
  if (error instanceof ApiException) throw error;
  throw new ServiceUnavailableException('门店账号操作暂不可用');
}

function authorize(live: AdminAuthorityLiveActor) {
  if (live.divisionId !== 0 || (live.level !== 0 && !hasAdminPermission(live.keys, 'store.manage')))
    throw new AuthException('无权管理门店账号', ApiErrorCode.ERR_AUTH);
}

function parse(body: Record<string, unknown>) {
  const { account, password, true_password, admin_password, revision } = body;
  const id = body.staff_id;
  if (Object.keys(body).length !== 6 || !['number', 'string'].includes(typeof id)
    || !/^(?:0|[1-9]\d{0,9})$/u.test(String(id)) || Number(id) > 2147483647
    || typeof account !== 'string' || !accountPattern.test(account)
    || typeof revision !== 'string' || !/^[0-9a-f]{64}$/u.test(revision)
    || typeof admin_password !== 'string' || !admin_password || admin_password.length > 256)
    throw new ValidateException('请核对门店账号、表单版本和管理员确认密码');
  if (typeof password !== 'string' || password !== true_password || password === admin_password
    || !password.trim() || /[\p{Cc}\p{Cs}]/u.test(password) || [...password].length < 12 || Buffer.byteLength(password) > 72)
    throw new ValidateException('两次密码需一致，至少12字符且最多72字节，不能使用平台密码');
  return { account, password, admin_password, revision, staffId: Number(id) };
}

async function target(db: DbClient, storeId: number) {
  const [store] = await db.select({ id: systemStore.id, version: sql<string>`xmin::text` }).from(systemStore)
    .where(and(eq(systemStore.id, storeId), eq(systemStore.isStore, 1), eq(systemStore.isShow, 1), eq(systemStore.isDel, 0)));
  if (!store) throw new NotFoundException('门店不可用');
  const rows = await db.select({ ...getTableColumns(staff), version: sql<string>`xmin::text` }).from(staff)
    .where(and(eq(staff.storeId, storeId), eq(staff.level, 0), eq(staff.isAdmin, 1), eq(staff.isManager, 1),
      eq(staff.isDel, 0))).limit(2);
  const row = rows[0];
  if (rows.length > 1 || (row && (row.id < 1 || row.status !== 1 || row.verifyStatus !== 1 || row.uid < 0
    || (row.account && !accountPattern.test(row.account))))) throw conflict();
  return { store, row: row ?? null };
}
type Target = Awaited<ReturnType<typeof target>>;

export class StoreAdministrator {
  constructor(private container: Container, private key: string, private storeId: number, private actor: AdminAuthorityActor) {}

  private sign(data: unknown) {
    if (!this.key) throw new ServiceUnavailableException('门店账号签名不可用');
    return createHmac('sha256', this.key).update(JSON.stringify(['store-account/v1', this.actor, this.storeId, data])).digest('hex');
  }

  private read<T>(fn: (db: DbClient, state: Target) => Promise<T>) {
    return adminReadSnapshot(this.container, async ({ db }) => {
      authorize(await loadAdminAuthorityReadActor(db, this.actor, grant));
      const result = await fn(db, await target(db, this.storeId));
      await assertAdminLegacyProductReadDeadline(db, this.actor);
      return result;
    }).catch(safeFailure);
  }

  form() {
    return this.read(async (_, state) => ({
      title: page, method: 'POST', action: '/adminapi/store/store/reset_admin/' + this.storeId, status: true,
      rules: [
        { type: 'hidden', field: 'staff_id', value: state.row?.id ?? 0 },
        { type: 'hidden', field: 'revision', value: this.sign(['form', state]) },
        { type: 'input', field: 'account', title: '登录账号', value: state.row?.account ?? '', required: true },
        ...[['password', '登录密码'], ['true_password', '确认密码'], ['admin_password', '当前平台管理员密码']]
          .map(([field, title]) => ({ type: 'input', props: { type: 'password' }, field, title, value: '', required: true })),
      ],
    }));
  }

  async reset(body: Record<string, unknown>) {
    const { account, password, admin_password, revision, staffId } = parse(body);
    const adminId = this.actor.id, path = '/store/store/reset_admin/' + this.storeId + '/' + revision;
    const journal = (db: DbClient) => db.select().from(systemLog).where(and(eq(systemLog.type, type),
      eq(systemLog.adminId, adminId), eq(systemLog.path, path))).limit(2);
    const receipt = (state: Target) => 'v1:' + state.row?.id + ':' + this.sign(['saved', revision, staffId, state]);
    const check = async (db: DbClient, state: Target) => {
      const prior = await journal(db);
      if (prior.length) {
        const [log] = prior;
        if (prior.length !== 1 || log.page !== page || log.method !== 'POST' || log.storeId || log.merchantId
          || state.row?.account !== account || receipt(state) !== log.action) throw conflict();
        return true;
      }
      if ((state.row?.id ?? 0) !== staffId || revision !== this.sign(['form', state])) throw conflict();
      return false;
    };

    // Do all bcrypt work without holding the staff or platform writer locks.
    const before = await this.read(async (db, state) => {
      const [admin] = await db.select({ pwd: systemAdmin.pwd }).from(systemAdmin).where(eq(systemAdmin.id, adminId));
      return { admin, state, replay: await check(db, state) };
    });
    if (!await bcrypt.compare(admin_password, before.admin.pwd) || await bcrypt.compare(password, before.admin.pwd))
      throw new ValidateException('请核对管理员密码，门店密码须与平台密码不同');
    if (before.replay && !await bcrypt.compare(password, before.state.row!.pwd)) throw conflict();
    const pwd = before.replay ? '' : await bcrypt.hash(password, 12);

    return withAdminAuthorityWriteTx(this.container, this.actor, grant, async (tx, live) => {
      authorize(live);
      // Match the existing staff writer's scope order. Serialize account
      // uniqueness and first creation, including legacy non-cooperating DML.
      for (const [key, scope] of [[731745, 1], [8214001, 0]]) {
        const [lock] = await tx.execute(sql`SELECT pg_try_advisory_xact_lock(${key},${scope}) AS locked`);
        if (lock.locked !== true) throw conflict();
      }
      await tx.execute(sql`LOCK TABLE ONLY public.system_store IN SHARE ROW EXCLUSIVE MODE NOWAIT`);
      await tx.execute(sql`LOCK TABLE ONLY public.system_store_staff IN ACCESS EXCLUSIVE MODE NOWAIT`);
      const current = await target(tx, this.storeId);
      if (await check(tx, current) !== before.replay) throw conflict();
      const unique = async (id: number) => {
        const duplicate = await tx.select({ id: staff.id }).from(staff).where(and(eq(staff.isDel, 0), ne(staff.id, id),
          sql`lower(btrim(${staff.account}))=lower(${account})`)).limit(1);
        if (duplicate.length) throw conflict();
      };
      await unique(current.row?.id ?? 0);
      let saved = current;
      if (!before.replay) {
        const insert = { storeId: this.storeId, account, pwd, uid: 0, avatar: '', staffName: '', phone: '', roles: '',
          lastIp: '', lastTime: 0, loginCount: 0, level: 0, verifyStatus: 1, orderStatus: 1, isAdmin: 1,
          isManager: 1, isCashier: 1, status: 1, notify: 0, isDel: 0, addTime: Math.floor(Date.now() / 1000) };
        if (!current.row) {
          const [capacity] = await tx.execute(sql`SELECT count(*) < 20000 AS available FROM system_store_staff`);
          if (!capacity.available) throw conflict();
        }
        const result = current.row
          ? await tx.update(staff).set({ account, pwd }).where(and(eq(staff.id, current.row.id),
            eq(staff.storeId, this.storeId), sql`xmin::text=${current.row.version}`)).returning({ id: staff.id })
          : await tx.insert(staff).values(insert).returning({ id: staff.id });
        if (result.length !== 1 || result[0].id < 1) throw conflict();
        saved = await target(tx, this.storeId);
        const expected = current.row ? { ...current.row, account, pwd } : { ...insert, id: result[0].id };
        if (!saved.row || saved.row.id !== result[0].id || current.store.version !== saved.store.version
          || (Object.keys(getTableColumns(staff)) as (keyof typeof staff.$inferSelect)[])
            .some(k => k === 'phone' ? saved.row!.phone.trimEnd() !== expected.phone.trimEnd() : saved.row![k] !== expected[k])) throw conflict();
        await recordLegacyMutation(tx, { adminId, path, method: 'POST', type, page, action: receipt(saved) });
        const after = await target(tx, this.storeId);
        if (receipt(after) !== receipt(saved) || !await check(tx, after)) throw conflict();
        await unique(saved.row.id);
      }
      authorize(await loadAdminAuthorityLiveActor(tx, this.actor, grant));
      await assertAdminLegacyProductReadDeadline(tx, this.actor);
      return { staff_id: saved.row!.id, replayed: before.replay };
    }).catch(safeFailure);
  }
}
