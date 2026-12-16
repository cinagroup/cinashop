import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { divisionApplicationForm, divisionRoleForm } from '@/services/division/AdminDivisionRoleRead';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

function scope(c: Context<AppHonoEnv>) {
  const current = c.get('adminInfo');
  if (!current || new URL(c.req.url).search) throw new ValidateException('事业部表单不接受查询参数');
  return { level: current.level, divisionId: current.divisionId,
    actor: { id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0 } };
}

export async function review(c: Context<AppHonoEnv>) {
  return jsonOk(c, await divisionApplicationForm(c.get('container'), Number(c.req.param('id')), Number(c.req.param('type')), scope(c)));
}

function form(type: 1 | 2 | 3) {
  return async (c: Context<AppHonoEnv>) => {
    const result = await divisionRoleForm(c.get('container'), Number(c.req.param('uid')), type, scope(c));
    return jsonOk(c, result);
  };
}
export const division = form(1);
export const agent = form(2);
export const staff = form(3);
