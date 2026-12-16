import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { workHistory } from '@/services/admin/AdminLegacyWorkHistory';
import { groupChatStatistics } from '@/services/admin/AdminLegacyWorkChatStatistics';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

function detail(kind: 'channel' | 'groupAuth') {
  return async (c: Context<AppHonoEnv>) => {
    if (new URL(c.req.url).search) throw new ValidateException('企微历史详情不接受查询参数');
    const id = c.req.param('id');
    if (!id || !/^[1-9][0-9]{0,9}$/u.test(id) || Number(id) > 2147483647) throw new ValidateException('企微历史记录 ID 无效');
    return jsonOk(c, await workHistory(c.get('container'), {
      id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
    }, kind, Number(id)));
  };
}

export const channel = detail('channel');
export const groupAuth = detail('groupAuth');

export async function statistics(c: Context<AppHonoEnv>) {
  return jsonOk(c, await groupChatStatistics(c.get('container'), {
    id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
  }, c.env, new URL(c.req.url).searchParams));
}
