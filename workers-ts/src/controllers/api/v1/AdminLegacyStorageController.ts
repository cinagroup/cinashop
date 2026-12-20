import { desc, eq, sql } from 'drizzle-orm';
import type { Context } from 'hono';
import type { AppVariables, Env } from '@/env';
import { systemStorage } from '@/models/schema';
import { adminReadSnapshot } from '@/services/admin/AdminReadSnapshot';
import { R2_IMAGE_TYPE } from '@/services/system/AttachmentService';
import { ValidateException } from '@/utils/errors';
import { prepareStatus } from './AdminStorageHistoryController';
import { jsonOk } from '@/utils/json';

type C = Context<{ Bindings: Env; Variables: AppVariables }>;

// The binding is the authority. A database row, even one marked active,
// cannot supply credentials or select a different object store at runtime.
export function storageBinding(env: Pick<Env, 'ASSETS_BUCKET'>) {
  const bucket = env.ASSETS_BUCKET;
  const configured = !!bucket && typeof bucket.get === 'function' && typeof bucket.put === 'function';
  return { type: R2_IMAGE_TYPE, name: 'Cloudflare R2', binding: 'ASSETS_BUCKET', configured, private: true };
}

function positive(value: string | null, fallback: number) {
  if (value === null) return fallback;
  if (!/^[1-9][0-9]{0,4}$/u.test(value)) throw new ValidateException('存储列表分页参数无效');
  return Number(value);
}

export function config(c: C) {
  if (new URL(c.req.url).search) throw new ValidateException('当前存储配置不接受查询参数');
  return jsonOk(c, storageBinding(c.env));
}

export async function list(c: C) {
  const query = new URL(c.req.url).searchParams;
  if (query.has('prepare_status')) return prepareStatus(c);
  for (const key of query.keys()) if (key !== 'page' && key !== 'limit') throw new ValidateException('存储列表查询参数无效');
  const page = positive(query.get('page'), 1), limit = positive(query.get('limit'), 20);
  const offset = (page - 1) * limit;
  if (limit > 100 || offset > 10_000) throw new ValidateException('存储列表超出分页范围');
  const t = systemStorage, active = storageBinding(c.env);
  const data = await adminReadSnapshot(c.get('container'), async ({ db }) => {
    const visible = eq(t.isDelete, 0);
    const rows = await db.select({
      id: t.id, name: t.name, type: t.type, region: t.region, acl: t.acl, domain: t.domain,
      cname: t.cname, is_ssl: t.isSsl, status: t.status, is_delete: t.isDelete,
      add_time: t.addTime, update_time: t.updateTime,
      // The key string must never cross the SQL projection boundary.
      access_key_configured: sql<boolean>`length(${t.accessKey}) > 0`,
    }).from(t).where(visible).orderBy(desc(t.id)).limit(limit).offset(offset);
    const [total] = await db.select({ count: sql<number>`count(*)::int` }).from(t).where(visible);
    if (!total || !Number.isSafeInteger(total.count) || rows.length !== Math.min(limit, Math.max(0, total.count - offset)))
      throw new Error('存储列表读取不完整');
    return { list: rows.map(row => ({ ...row, runtime_authority: false })), count: total.count, active };
  });
  return jsonOk(c, data);
}
