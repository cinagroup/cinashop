import { createHash, timingSafeEqual } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { Container } from '@/lib/di';
import { AuthException, NotFoundException } from '@/utils/errors';

type QrTx = Pick<Container['db'], 'execute'>;
export type SeckillQrOwner = { activityId: number; baseProductId: number; ownerType: 0 | 1 | 2; ownerRelationId: number };
export interface SeckillQrActor {
  readonly uid: number; readonly authVersion: string; readonly expiresAt: number;
}

const MAX_INT = 2_147_483_647;
const validId = (n: unknown, minimum = 1): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= minimum && n <= MAX_INT;
const missing = (): never => { throw new NotFoundException('秒杀活动不存在或归属已变化'); };
const nowSeconds = () => Math.floor(Date.now()/1000);

export function validOwner(o: SeckillQrOwner): boolean {
  return validId(o.activityId) && validId(o.baseProductId) &&
    (o.ownerType === 0 ? o.ownerRelationId === 0 : [1,2].includes(o.ownerType) && validId(o.ownerRelationId));
}
export function sameOwner(a: SeckillQrOwner, b: SeckillQrOwner): boolean {
  return a.activityId===b.activityId && a.baseProductId===b.baseProductId && a.ownerType===b.ownerType &&
    a.ownerRelationId===b.ownerRelationId;
}
export function requireActor(actor: SeckillQrActor) {
  if (!actor || !validId(actor.uid,0)) throw new AuthException();
  if (actor.uid === 0 ? actor.authVersion !== '' || actor.expiresAt !== 0 :
      typeof actor.authVersion !== 'string' || !/^[a-f0-9]{32}$/u.test(actor.authVersion) ||
      !Number.isSafeInteger(actor.expiresAt) || actor.expiresAt <= nowSeconds()) throw new AuthException('请重新登录');
}
/** Exact independent live product/tenant and requester recheck. The receipt is
 * supplied by the successful default read, not inferred from HTTP body/query.
 * During winner installation lock the actual authority rows; the target must
 * explicitly admit the requisite locks and role. No purchase decision here. */
export async function assertAuthority(tx: QrTx, owner: SeckillQrOwner, actor: SeckillQrActor, writable: boolean) {
  requireActor(actor);
  const rows = await tx.execute<SeckillQrOwner & {parentId:number;productType:number}>(sql`SELECT a.id AS "activityId", p.id AS "baseProductId", p.type AS "ownerType",
    p.relation_id AS "ownerRelationId",p.pid AS "parentId",p.product_type AS "productType"
    FROM ONLY public.store_seckill a JOIN ONLY public.store_product p ON p.id=a.product_id AND
      p.type=a.type AND p.relation_id=a.relation_id AND p.product_type=a.product_type
    WHERE a.id=${owner.activityId} AND a.is_show=1 AND a.is_del=0 AND a.status=1
      AND p.id>0 AND p.is_show=1 AND p.is_del=0 AND p.is_verify=1 AND p.is_vip_product=0 AND p.is_presale_product=0
      AND p.product_type BETWEEN 0 AND 4 AND p.pid>=0 AND p.pid<>p.id
      AND ((p.type=0 AND p.relation_id=0 AND p.pid=0) OR (p.type IN (1,2) AND p.relation_id>0))
      AND (p.pid=0 OR EXISTS(SELECT 1 FROM ONLY public.store_product parent WHERE parent.id=p.pid AND parent.pid=0
        AND parent.type=0 AND parent.relation_id=0 AND parent.product_type=p.product_type
        AND parent.is_show=1 AND parent.is_del=0 AND parent.is_verify=1))
      LIMIT 2 ${writable ? sql`FOR SHARE OF a,p` : sql``}`);
  if (rows.length !== 1 || !validOwner(rows[0]) || !sameOwner(owner,rows[0])) return missing();
  const {parentId,productType}=rows[0];
  if (!validId(parentId,0) || !validId(productType,0) || productType>4 || parentId===owner.baseProductId) return missing();
  if (writable && parentId>0) {
    const parents=await tx.execute<{id:number}>(sql`SELECT id FROM ONLY public.store_product WHERE id=${parentId}
      AND pid=0 AND type=0 AND relation_id=0 AND product_type=${productType}
      AND is_show=1 AND is_del=0 AND is_verify=1 LIMIT 2 FOR SHARE`);
    if (parents.length!==1 || parents[0]?.id!==parentId) return missing();
  }
  if (owner.ownerType !== 0) {
    const table = owner.ownerType === 1 ? sql`ONLY public.system_store` : sql`ONLY public.system_supplier`;
    const [row, ...other] = await tx.execute<{id: number}>(sql`SELECT id FROM ${table} WHERE id=${owner.ownerRelationId}
      AND is_show=1 AND is_del=0 ${owner.ownerType===1 ? sql`AND is_store=1` : sql``}
      LIMIT 2 ${writable ? sql`FOR SHARE` : sql``}`);
    if (!row || row.id !== owner.ownerRelationId || other.length) return missing();
  }
  if (actor.uid > 0) {
    const accounts = await tx.execute<{uid:number;pwd:string}>(sql`SELECT uid,pwd FROM ONLY public."user"
      WHERE uid=${actor.uid} AND status=1 AND is_del=0 AND delete_time IS NULL
      LIMIT 2 ${writable ? sql`FOR SHARE` : sql``}`);
    const account = accounts[0];
    if (accounts.length!==1 || account.uid!==actor.uid || typeof account.pwd!=='string') throw new AuthException('请重新登录');
    const expected = createHash('md5').update(account.pwd).digest();
    if (!timingSafeEqual(expected, Buffer.from(actor.authVersion,'hex'))) throw new AuthException('登录状态已变化');
  }
  requireActor(actor);
}
