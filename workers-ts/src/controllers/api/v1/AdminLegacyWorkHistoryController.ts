import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { channelName, writeChannel } from '@/services/admin/AdminLegacyWorkChannelWrite';
import { workHistory } from '@/services/admin/AdminLegacyWorkHistory';
import { groupChatStatistics, groupChatStatisticsList } from '@/services/admin/AdminLegacyWorkChatStatistics';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

function detail(kind: 'channel' | 'groupAuth') {
  return async (c: Context<AppHonoEnv>) => {
    if (new URL(c.req.url).search) throw new ValidateException('企微历史详情不接受查询参数');
    const id = c.req.param('id');
    if (!id || !/^[1-9][0-9]{0,9}$/u.test(id) || Number(id) > 2147483647) throw new ValidateException('企微历史记录 ID 无效');
    const result = await workHistory(c.get('container'), {
      id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
    }, kind, Number(id), c.env.APP_KEY);
    if (result.tag) c.header('ETag', '"' + result.tag + '"');
    return jsonOk(c, result.data);
  };
}

export const channel = detail('channel');
export const groupAuth = detail('groupAuth');

export async function statistics(c: Context<AppHonoEnv>) {
  return jsonOk(c, await groupChatStatistics(c.get('container'), {
    id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
  }, c.env, new URL(c.req.url).searchParams));
}

export async function statisticsList(c: Context<AppHonoEnv>) {
  if (['x-tenant-id','x-supplier-id','x-store-id','x-merchant-id','x-corp-id','x-admin-id'].some(key => c.req.raw.headers.has(key)))
    throw new ValidateException('客户群统计不接受身份或企业选择');
  return jsonOk(c, await groupChatStatisticsList(c.get('container'), {
    id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
  }, c.env, new URL(c.req.url).searchParams));
}

function mutate(archive: boolean) {
  return async (c: Context<AppHonoEnv>) => {
    const request = c.req.raw;
    const tag = /^"([a-f0-9]{64})"$/u.exec(request.headers.get('if-match') ?? '');
    if (!tag || ['x-tenant-id', 'x-supplier-id', 'x-store-id', 'x-merchant-id', 'x-corp-id', 'x-admin-id',
      'x-http-method-override'].some(key => request.headers.has(key))) throw new ValidateException('请核对渠道码版本和操作范围');
    if (archive && (request.body !== null || request.headers.has('transfer-encoding') || request.headers.has('content-encoding')
      || (request.headers.get('content-length') ?? '0') !== '0')) throw new ValidateException('归档不接受请求正文');
    const name = archive ? null : channelName(await legacyWriteBody(request, 512));
    return jsonOk(c, await writeChannel(c.get('container'), {
      id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
    }, c.env.APP_KEY, Number(c.req.param('id')), tag[1], name));
  };
}

export const rename = mutate(false);
export const archive = mutate(true);
