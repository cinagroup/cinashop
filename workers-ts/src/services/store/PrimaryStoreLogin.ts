import { createHmac, randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { and, eq, sql } from 'drizzle-orm';
import type { Env } from '@/env';
import type { Container, DbClient } from '@/lib/di';
import { systemStore as store, systemStoreStaff as staff } from '@/models/schema';
import { getRedis } from '@/utils/cache';
import { ApiException, HttpApiException, ServiceUnavailableException } from '@/utils/errors';
import { adminReadSnapshot } from '@/services/admin/AdminReadSnapshot';
import { assertAdminLegacyProductReadDeadline } from '@/services/admin/AdminLegacyProductReadAuthority';
import { recordLegacyMutation } from '@/services/admin/AdminLegacyMutationLog';
import { loadAdminAuthorityLiveActor, withAdminAuthorityWriteTx, type AdminAuthorityActor,
  type AdminAuthorityLiveActor } from '@/services/admin/AdminAuthorityWriteService';
import { authorizeManagerOperationOwnerReadTx, type ManagerOrderActor } from './ManagerOrderOperationRequest';
import { requireStoreManagerScope } from './StoreManagerScope';

const grant = 'store_login.manage';
const now = () => Math.floor(Date.now()/1000);
const invalid = () => new HttpApiException('请核对门店主管理员身份并重新申请登录码', 409, 409);
const unavailable = () => new ServiceUnavailableException('门店登录暂不可用');
function authorize(live: AdminAuthorityLiveActor) {
  if (live.divisionId !== 0 || (live.level !== 0 && (!live.keys.has(grant) || !live.keys.has('store.manage'))))
    throw new HttpApiException('无权打开门店登录入口',403,403);
}

function digest(env: Env, ...fields: unknown[]) {
  if (!env.APP_KEY) throw unavailable();
  return createHmac('sha256',env.APP_KEY).update(JSON.stringify(['primary-store-login-v1',...fields])).digest('hex');
}

// Do not turn a missing or disabled primary into an arbitrary manager of the same store.
async function target(db: DbClient, id: number, uid?: number) {
  const rows = await db.select({ staffId:staff.id, uid:staff.uid, account:staff.account, pwd:staff.pwd,
    active:staff.status, manager:staff.isManager, orders:staff.orderStatus, verify:staff.verifyStatus,
    staffVersion:sql<string>`${staff}.xmin::text`, storeVersion:sql<string>`${store}.xmin::text` })
    .from(staff).innerJoin(store,eq(staff.storeId,store.id)).where(and(eq(store.id,id),eq(store.isStore,1),
      eq(store.isShow,1),eq(store.isDel,0),eq(staff.level,0),eq(staff.isAdmin,1),eq(staff.isDel,0))).limit(2);
  const row = rows[0];
  if (rows.length !== 1 || row.staffId < 1 || row.uid < 1 || (uid !== undefined && uid !== row.uid)
    || row.active !== 1 || row.manager !== 1 || row.orders !== 1 || row.verify !== 1
    || !/^[a-zA-Z0-9][a-zA-Z0-9_.-]{2,49}$/u.test(row.account)
    || !/^\$2[aby]\$1[0-2]\$[./0-9A-Za-z]{53}$/u.test(row.pwd)) throw invalid();
  const duplicates = await db.select({id:staff.id}).from(staff).where(and(eq(staff.isDel,0),
    sql`lower(btrim(${staff.account}))=lower(${row.account})`)).limit(2);
  if (duplicates.length !== 1 || duplicates[0].id !== row.staffId) throw invalid();
  const scope = await requireStoreManagerScope(db,row.uid,id);
  if (scope.staff_id !== row.staffId) throw invalid();
  return { ...row, scope:scope.scope_key };
}

export async function issueStoreLogin(container: Container, env: Env, actor: AdminAuthorityActor, id: number) {
  const redis = getRedis(env);
  if (!redis || !env.APP_KEY) throw unavailable();
  const code = id + '.' + Buffer.from(randomBytes(24)).toString('base64url');
  const deadline = Math.min(actor.expiresAt, now()+120);
  // The audit is committed before publishing a usable selection. No database
  // transaction is held across Redis or password verification.
  const entry = await withAdminAuthorityWriteTx(container,actor,grant,async (tx,live)=>{
    authorize(live);
    const row = await target(tx,id);
    const seal = digest(env,code,deadline,row);
    await recordLegacyMutation(tx,{ adminId:actor.id,path:'store/store/login/'+id,method:'GET',
      type:'store_login_entry',page:'申请门店主管理员登录码',action:JSON.stringify({id,deadline}) });
    authorize(await loadAdminAuthorityLiveActor(tx,actor,grant));
    if (digest(env,code,deadline,await target(tx,id)) !== seal) throw invalid();
    await assertAdminLegacyProductReadDeadline(tx,actor);
    return { seal, uid:row.uid };
  });
  const ttl = deadline-now();
  if (ttl <= 0 || ttl > 120) throw invalid();
  const key = 'store-login:' + digest(env,code,entry.uid);
  const result = await redis.set(key,deadline+'.'+entry.seal,{nx:true,ex:ttl});
  if (result !== 'OK' || deadline <= now()) throw unavailable();
  return { store_id:id, code, expires_at:deadline };
}

export async function enterPrimaryStore(container: Container, env: Env, actor: ManagerOrderActor,
  id: number, code: string, password: string) {
  const redis = getRedis(env);
  if (!redis) throw unavailable();
  // One guess, by the selected principal only. No password, UID or store name in Redis.
  const proof = await redis.getdel<string>('store-login:' + digest(env,code,actor.uid));
  if (typeof proof !== 'string' || !/^\d{10}\.[a-f0-9]{64}$/u.test(proof)) throw invalid();
  const deadline = Number(proof.split('.')[0]);
  const read = () => adminReadSnapshot(container,async ({db})=>{
    await authorizeManagerOperationOwnerReadTx(db,actor);
    const row = await target(db,id,actor.uid);
    if (deadline <= now() || deadline > now()+120 || actor.expiresAt <= now()
      || proof !== deadline+'.'+digest(env,code,deadline,row)) throw invalid();
    return row;
  });
  const before = await read();
  if (!await bcrypt.compare(password,before.pwd)) throw invalid();
  const result = await read();
  return { store_id:id, staff_id:result.staffId, actor_uid:actor.uid };
}

export function storeLoginFailure(error: unknown): never {
  if (error instanceof ApiException) throw error;
  throw unavailable();
}
