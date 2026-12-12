import type { Context } from 'hono';
import type { AppVariables, Env } from '@/env';
import { AdminMembershipRightAuthorService } from '@/services/admin/AdminMembershipRightAuthorService';
import { parseMembershipRightAuthorJson } from '@/services/admin/AdminMembershipRightInput';
import { categoryStyleNumbersExact as jsonNumbersExact } from '@/services/content/ProductCategoryStyleReadService';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';
import { readBoundedUtf8Text } from '@/utils/request-body';

type C = Context<{ Bindings: Env; Variables: AppVariables }>;

/** The historic URL must never select the unversioned TS fallback by omitting
 * author. The domain service rechecks the current actor inside its write lock. */
async function write(c: C, operation: 'save' | 'saveContent') {
  const request = c.req.raw;
  if (/[?#]/u.test(request.url)) throw new ValidateException('权益保存不接受查询参数');
  if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/iu.test(request.headers.get('content-type') ?? '')
    || request.headers.has('content-encoding')) throw new ValidateException('请提交 UTF-8 JSON');
  const raw = await readBoundedUtf8Text(request, 256 * 1024);
  let body: Record<string, unknown>;
  try { body = parseMembershipRightAuthorJson(raw); }
  catch { throw new ValidateException('会员权益请求无效或字段重复'); }
  if (body.author !== 1 || !jsonNumbersExact(raw)) throw new ValidateException('请使用会员权益编辑模式并提交准确数值');
  const actor = {
    id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
  };
  const service = new AdminMembershipRightAuthorService(c.get('container'), c.env);
  const result = await service[operation](c.req.param('id'), body, actor);
  return jsonOk(c, result, operation === 'save' ? '权益保存成功' : '权益内容保存成功');
}

export const save = (c: C) => write(c, 'save');
export const saveContent = (c: C) => write(c, 'saveContent');
