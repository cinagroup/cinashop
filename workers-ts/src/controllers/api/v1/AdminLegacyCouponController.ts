import { sql } from 'drizzle-orm';
import type { Context } from 'hono';
import type { AppVariables, Env } from '@/env';
import { createContainerFromDb, withTx } from '@/lib/di';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { AdminCouponIssueService } from '@/services/admin/AdminCouponIssueService';
import { AdminCouponRecordService, parseAdminCouponRecordQuery } from '@/services/admin/AdminCouponRecordService';
import { AdminCouponTemplateService } from '@/services/admin/AdminCouponTemplateService';
import { AdminPermissionService } from '@/services/admin/AdminPermissionService';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

type C = Context<{ Bindings: Env; Variables: AppVariables }>;

/** Global wallet history has different filters and status semantics from an issue's claim log. */
export async function records(c: C) {
  const params = new URL(c.req.url).searchParams;
  for (const [key, value] of params) {
    if (!['status', 'nickname', 'coupon_title', 'page', 'limit'].includes(key)
      || (['page', 'limit'].includes(key) && !/^[1-9]\d{0,4}$/u.test(value))
      || (key === 'status' && value && !/^[0-3]$/u.test(value)))
      throw new ValidateException('领取记录筛选条件无效');
  }
  const query = parseAdminCouponRecordQuery(Object.fromEntries(params));
  if ((query.page - 1) * query.limit > 10000) throw new ValidateException('分页偏移不能超过10000');
  const data = await withTx(c.get('container'), async tx => {
    await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
    return new AdminCouponRecordService(createContainerFromDb(tx)).list(query);
  });
  return jsonOk(c, data);
}

function actor(c: C) {
  const admin = c.get('adminInfo');
  if (!admin) throw new ValidateException('管理员身份不存在');
  return admin;
}

function issue(operation: 'create' | 'status' | 'delete') {
  return async (c: C) => {
    const admin = actor(c);
    const body = await legacyWriteBody(c.req.raw, 16384);
    const service = new AdminCouponIssueService(c.get('container'), c.env.APP_KEY);
    return jsonOk(c, await service.mutate(operation, c.req.param('id'), body, { id: admin.id }), '操作成功');
  };
}

function template(operation: 'create' | 'invalidate' | 'delete' | 'publish') {
  return async (c: C) => {
    const admin = actor(c);
    const container = c.get('container');
    const id = c.req.param('id');
    if (operation === 'publish') {
      await new AdminPermissionService(container).assertAuthorized(admin, 'GET', '/adminapi/marketing/coupon-templates');
    }
    const body = await legacyWriteBody(c.req.raw, 16384);
    // This historical entry carries the sole template identity in the path.
    if (operation === 'publish') {
      if (Object.hasOwn(body, 'template_id')) throw new ValidateException('模板身份只能由路径指定');
      body.template_id = Number(id);
    }
    const service = new AdminCouponTemplateService(container, c.env.APP_KEY);
    return jsonOk(c, await service.mutate(operation, operation === 'publish' ? undefined : id, body, { id: admin.id }), '操作成功');
  };
}

export const createIssue = issue('create');
export const issueStatus = issue('status');
export const removeIssue = issue('delete');
export const createTemplate = template('create');
export const invalidateTemplate = template('invalidate');
export const removeTemplate = template('delete');
export const publishTemplate = template('publish');
