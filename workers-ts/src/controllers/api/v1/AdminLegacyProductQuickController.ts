import { and, eq, sql } from 'drizzle-orm';
import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import type { DbClient } from '@/lib/di';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { storeProduct as product, systemLog } from '@/models/schema';
import { loadAdminAuthorityLiveActor, withAdminAuthorityWriteTx, type AdminAuthorityLiveActor } from '@/services/admin/AdminAuthorityWriteService';
import { recordLegacyMutation } from '@/services/admin/AdminLegacyMutationLog';
import { assertAdminLegacyProductReadDeadline } from '@/services/admin/AdminLegacyProductReadAuthority';
import { hasAdminPermission } from '@/services/admin/AdminPermissionService';
import { tryLockProductWrite } from '@/services/product/ProductAssociationService';
import { ApiErrorCode, AuthException, HttpApiException, NotFoundException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';
import { createHash } from 'node:crypto';

const grant = 'product_sort.manage';
const audit = { type: 'product_sort', method: 'PUT', page: '商品快速编辑排序' };
const conflict = () => new HttpApiException('商品或排序已变化，请刷新后重试', 409, 409);
function platform(live: AdminAuthorityLiveActor) {
  if (live.divisionId !== 0 || (live.level !== 0 && !hasAdminPermission(live.keys, 'product.manage')))
    throw new AuthException('无权修改平台商品排序', ApiErrorCode.ERR_AUTH);
}

const integer = (value: unknown, min = 0): value is number => typeof value === 'number'
  && Number.isInteger(value) && value >= min && value <= 2147483647;

function parse(body: Record<string, unknown>) {
  const { expected_sort: expected, expected_add_time: created, sort, request_id: request } = body;
  if (Object.keys(body).length !== 4 || !integer(expected, -2147483648) || !integer(created) || !integer(sort)
    || sort === expected || typeof request !== 'string'
    || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(request))
    throw new ValidateException('请提交商品创建时间、原排序、新排序和唯一请求号');
  return { expected, created, sort, request };
}

const eligible = (id: number) => and(eq(product.id, id), eq(product.pid, 0), eq(product.type, 0),
  eq(product.relationId, 0), eq(product.isVerify, 1), eq(product.isDel, 0));

async function state(tx: DbClient, id: number) {
  const [row] = await tx.select({
    sort: product.sort, created: product.addTime, version: sql<string>`xmin::text`,
    unchanged: sql<string>`encode(sha256(convert_to((to_jsonb(${product})-'sort')::text,'UTF8')),'hex')`,
  }).from(product).where(eligible(id)).for('update', { noWait: true });
  if (!row) throw new NotFoundException('找不到可排序的平台商品');
  return row;
}

// Use the catalog's exact sort and creation fields. A full product save could
// overwrite SKU, ownership and sale data that this editor never received.
export async function sort(c: Context<AppHonoEnv>) {
  const id = Number(c.req.param('id'));
  const actor = { id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0 };
  const input = parse(await legacyWriteBody(c.req.raw, 1024));
  const path = '/product/product/set_product/' + input.request;
  const result = await withAdminAuthorityWriteTx(c.get('container'), actor, grant, async (tx, live) => {
    platform(live);
    if (!await tryLockProductWrite(tx, id)) throw conflict();
    const before = await state(tx, id);
    const logs = () => tx.select().from(systemLog).where(and(eq(systemLog.adminId, actor.id),
      eq(systemLog.path, path), eq(systemLog.type, audit.type))).limit(2);
    const summary = (version: string) => id + ':' + createHash('sha256')
      .update(JSON.stringify([actor, id, input, before.unchanged, version])).digest('hex');
    const replayed = (await logs()).length !== 0;
    if (!replayed) {
      if (input.expected !== before.sort || input.created !== before.created) throw conflict();
      const [row] = await tx.update(product).set({ sort: input.sort }).where(and(eligible(id),
        eq(product.sort, input.expected), eq(product.addTime, input.created))).returning({ version: sql<string>`xmin::text` });
      if (!row) throw conflict();
      await recordLegacyMutation(tx, { ...audit, adminId: actor.id, path, action: summary(row.version) });
    }
    const events = await logs(), saved = await state(tx, id);
    if (events.length !== 1 || events[0].page !== audit.page || events[0].method !== audit.method
      || events[0].action !== summary(saved.version) || events[0].merchantId || events[0].storeId
      || saved.sort !== input.sort || saved.created !== input.created || saved.unchanged !== before.unchanged) throw conflict();
    platform(await loadAdminAuthorityLiveActor(tx, actor, grant));
    await assertAdminLegacyProductReadDeadline(tx, actor);
    return { id, sort: saved.sort, request_id: input.request, replayed };
  });
  return jsonOk(c, result, '排序修改成功');
}
