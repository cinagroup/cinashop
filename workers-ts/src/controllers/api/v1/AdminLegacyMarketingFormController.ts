import type { Context } from 'hono';
import type { AppVariables, Env } from '@/env';
import { marketingForm, type MarketingForm } from '@/services/admin/AdminLegacyMarketingFormService';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

function read(kind: MarketingForm) {
  return async (c: Context<{ Bindings: Env; Variables: AppVariables }>) => {
    if (new URL(c.req.url).search) throw new ValidateException('营销表单不接受查询参数');
    return jsonOk(c, await marketingForm(c.get('container'), {
      id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
    }, kind, c.req.param(kind === 'createTemplate' ? 'type' : 'id')));
  };
}
export const integralCategory = read('integralCategory');
export const publishTemplate = read('publishTemplate');
export const issueStatus = read('issueStatus');
export const createTemplate = read('createTemplate');
