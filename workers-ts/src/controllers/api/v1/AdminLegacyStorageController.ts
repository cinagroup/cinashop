import type { Context } from 'hono';
import type { AppVariables, Env } from '@/env';
import { readStorageCatalog, storageBinding } from '@/services/system/AttachmentService';
import { ValidateException } from '@/utils/errors';
import { prepareStatus } from './AdminStorageHistoryController';
import { jsonOk } from '@/utils/json';

type C = Context<{ Bindings: Env; Variables: AppVariables }>;

export { storageBinding };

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
  const data = await readStorageCatalog(c.get('container'), c.env, offset, limit);
  return jsonOk(c, data);
}
