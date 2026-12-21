import { createHmac, timingSafeEqual } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import type { Env } from '@/env';
import { withTx, type Container, type DbClient } from '@/lib/di';
import { systemAdmin as account, systemSupplier as supplier } from '@/models/schema';
import { HttpApiException, ServiceUnavailableException } from '@/utils/errors';

type TargetEnv = Pick<Env,'APP_KEY'|'ALLOWED_ORIGINS'> & { PUBLIC_SUPPLIER_ORIGIN?: string };
type Primary = typeof account.$inferSelect;
const now = () => Math.floor(Date.now()/1000);
const stale = () => new HttpApiException('请从平台重新选择供应商并使用主账号登录',409,409);
export const targetLifetime = 120;

function originFor(env:TargetEnv) {
  const origin = env.PUBLIC_SUPPLIER_ORIGIN;
  if (origin && origin.length <= 256 && env.APP_KEY && env.ALLOWED_ORIGINS?.split(',').some(item=>item.trim()===origin)) {
    try {
      const url = new URL(origin);
      if (url.protocol==='https:' && url.origin===origin && url.hostname.includes('.')) return origin;
    } catch { /* Configuration errors never disclose the configured destination. */ }
  }
  throw new ServiceUnavailableException('供应商登录入口暂不可用');
}

// The selector conveys no login right. Only the supplier's own primary
// password and the configured challenge can authenticate that account.
export async function supplierLoginTarget(db:DbClient,env:TargetEnv,id:number,deadline:number,nonce:string,
  authenticated?:Primary) {
  const origin=originFor(env);
  if (deadline<=now() || deadline>now()+targetLifetime) throw stale();
  const [row]=await db.select({primary:account.id,name:supplier.supplierName,
    businessVersion:sql<string>`${supplier}.xmin::text`,accountVersion:sql<string>`${account}.xmin::text`})
    .from(supplier).innerJoin(account,eq(supplier.adminId,account.id))
    .where(and(eq(supplier.id,id),eq(supplier.isDel,0),eq(supplier.isShow,1),
      eq(account.adminType,4),eq(account.relationId,id),eq(account.isDel,0),eq(account.status,1),
      eq(account.divisionId,0),eq(account.level,0),
      sql`${account.id}>0 and btrim(${account.account})<>'' and ${account.pwd}<>''
        and not exists(select from system_admin other where other.id<>${account.id}
          and lower(other.account)=lower(${account.account}))
        and not exists(select from system_supplier other where other.id<>${supplier.id}
          and other.admin_id=${account.id} and other.is_del=0)`,
      authenticated && and(eq(account.id,authenticated.id),eq(account.account,authenticated.account),
        eq(account.pwd,authenticated.pwd),eq(account.loginCount,authenticated.loginCount))));
  if (!row || deadline<=now()) throw stale();
  const seal=createHmac('sha256',env.APP_KEY).update(JSON.stringify(['supplier-primary-login-v1',
    origin,id,deadline,nonce,row.primary,row.businessVersion,row.accountVersion])).digest('hex');
  return {origin, supplier_id:id, supplier_name:row.name, expires_at:deadline,
    target:[id,deadline,nonce,seal].join('.')};
}

export async function checkSupplierLoginTarget(db:DbClient,env:TargetEnv,admin:Primary,raw:unknown) {
  if (typeof raw!=='string' || !/^[1-9]\d{0,9}\.[1-9]\d{9}\.[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}\.[a-f0-9]{64}$/u.test(raw)) throw stale();
  const [id,deadline,nonce]=raw.split('.');
  if (Number(id)!==admin.relationId) throw stale();
  const expected=await supplierLoginTarget(db,env,admin.relationId,Number(deadline),nonce,admin);
  if (!timingSafeEqual(Buffer.from(expected.target),Buffer.from(raw))) throw stale();
}

// Consume the selection by updating the locked account generation. A second
// tab, a password reset or a concurrent ordinary login invalidates the link.
export async function consumeSupplierLoginTarget(container:Container,env:TargetEnv,admin:Primary,target:unknown) {
  await withTx(container,async tx=>{
    await tx.execute(sql`select id from system_supplier where id=${admin.relationId} for share nowait`);
    await tx.execute(sql`select id from system_admin where id=${admin.id} for update nowait`);
    await checkSupplierLoginTarget(tx,env,admin,target);
    const next=admin.loginCount+1, stamp=now();
    const changed=await tx.update(account).set({lastTime:stamp,loginCount:next})
      .where(and(eq(account.id,admin.id),eq(account.loginCount,admin.loginCount))).returning({id:account.id});
    if (changed.length!==1) throw stale();
    await tx.execute(sql`set constraints all immediate`);
    const [valid]=await tx.select({id:account.id}).from(account).innerJoin(supplier,eq(account.id,supplier.adminId))
      .where(and(eq(supplier.id,admin.relationId),eq(supplier.isDel,0),eq(supplier.isShow,1),
        eq(account.id,admin.id),eq(account.relationId,supplier.id),eq(account.status,1),eq(account.isDel,0),
        eq(account.adminType,4),eq(account.level,0),eq(account.divisionId,0),eq(account.loginCount,next),
        eq(account.lastTime,stamp),eq(account.pwd,admin.pwd),eq(account.account,admin.account)));
    if (!valid || Number(String(target).split('.')[1])<=now()) throw stale();
  });
}
