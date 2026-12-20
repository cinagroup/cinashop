import { and, eq, sql } from 'drizzle-orm';
import type { Context } from 'hono';
import type { AppVariables, Env } from '@/env';
import { createContainerFromDb, withTx } from '@/lib/di';
import { assertConfirmedGet } from '@/middleware/private-confirmed-admin-get';
import { confirmCardDelivery, deliveryReceipt, prepareCardDelivery, redeemCardDelivery } from '@/services/admin/AdminMembershipCardDelivery';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { systemLog } from '@/models/schema';
import { acquireAdminAuthorityWriteBarrier, adminAuthorityWriteError, loadAdminAuthorityLiveActor } from '@/services/admin/AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline, authorizeAdminLegacyProductRead } from '@/services/admin/AdminLegacyProductReadAuthority';
import { AdminPaidMembershipService } from '@/services/user/AdminPaidMembershipService';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';
import { readBoundedUtf8Text } from '@/utils/request-body';

type C = Context<{ Bindings: Env; Variables: AppVariables }>;
const queries = {
  batches: ['title'],
  cards: ['card_number', 'phone', 'is_status', 'is_use'],
  records: ['name', 'member_type', 'pay_type', 'start_time', 'end_time', 'add_time'],
};
function actor(c: C) {
  return { id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0 };
}
function invalid(message: string): never { throw new ValidateException(message); }

function filters(c: C, kind: keyof typeof queries) {
  const params = new URL(c.req.url).searchParams;
  for (const [key, value] of params) {
    if (!['page', 'limit', ...queries[kind]].includes(key) || value.length > 100)
      invalid('会员筛选条件无效');
    if (['page', 'limit'].includes(key) && !/^[1-9]\d{0,4}$/u.test(value)) invalid('会员分页参数无效');
    if (['is_use', 'is_status'].includes(key) && !['', '0', '1'].includes(value)) invalid('卡片状态无效');
    if (key === 'member_type' && !['', 'card', 'free'].includes(value)
      && (!/^[1-9]\d{0,9}$/u.test(value) || Number(value) > 2147483647)) invalid('会员套餐筛选无效');
    if (key === 'pay_type' && !['', 'free', 'weixin', 'alipay', 'yue', 'admin'].includes(value)) invalid('支付方式无效');
  }
  const page = Number(params.get('page') ?? 1), limit = Number(params.get('limit') ?? 20);
  if (limit > 100 || (page - 1) * limit > 10000) invalid('会员分页超出范围');
  if (params.has('add_time')) {
    if (params.has('start_time') || params.has('end_time')) invalid('会员记录时间筛选重复');
    const dates = params.get('add_time')!.split(',');
    if (dates.length !== 2) invalid('会员记录时间范围不完整');
    for (const date of dates) {
      if (!/^\d{4}-\d{2}-\d{2}$/u.test(date) || !Number.isFinite(Date.parse(date))
        || new Date(date).toISOString().slice(0, 10) !== date) invalid('会员日期无效');
    }
  }
  if (params.has('start_time') || params.has('end_time')) {
    for (const key of ['start_time', 'end_time']) {
      const value = params.get(key) ?? '';
      if (!/^[1-9]\d{0,9}$/u.test(value) || Number(value) > 2147483647) invalid('会员记录起止秒数无效');
    }
  }
  return Object.fromEntries(params);
}

function read(kind: keyof typeof queries) {
  return async (c: C) => {
    const query = filters(c, kind), identity = actor(c);
    return jsonOk(c, await withTx(c.get('container'), async tx => {
      await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
      await tx.execute(sql`SET LOCAL statement_timeout='5s'`);
      await authorizeAdminLegacyProductRead(tx, identity, 'paid_membership.view');
      const service = new AdminPaidMembershipService(createContainerFromDb(tx));
      const data = kind === 'cards' ? await service.cards(c.req.param('card_batch_id'), query) : await service[kind](query);
      await assertAdminLegacyProductReadDeadline(tx, identity);
      return data;
    }));
  };
}
export const batches = read('batches');
export const cards = read('cards');
export const records = read('records');

async function command(c: C, operation: 'batch' | 'plan' | 'delete') {
  const id = Number(c.req.param('id')), identity = actor(c);
  const data = operation === 'delete' ? {} : await legacyWriteBody(c.req.raw, 16384);
  if (operation === 'delete' && await readBoundedUtf8Text(c.req.raw, 1024) !== '') invalid('删除套餐只接受路径身份');
  const allowed = operation === 'batch' ? ['title', 'use_day', 'sort', 'status', 'remark', ...(id ? [] : ['total_num'])]
    : ['title', 'type', 'price', 'pre_price', 'vip_day', 'is_label', 'sort'];
  if (!id) allowed.push('request_id');
  const exporting = !id && operation === 'batch' && data.delivery === 'export';
  if (exporting) allowed.push('delivery');
  for (const [key, value] of Object.entries(data)) {
    if (!allowed.includes(key) || !['number', 'string'].includes(typeof value)) invalid('会员操作字段无效');
    if (['title', 'remark', 'type'].includes(key) && typeof value !== 'string') invalid('会员文本字段无效');
    if (['use_day', 'vip_day', 'total_num', 'is_label', 'status', 'sort'].includes(key)
      && !/^-?(?:0|[1-9]\d{0,9})$/u.test(String(value))) invalid('会员数值字段无效');
  }
  // The real card secrets must only be returned by the original committed creation.
  const request = data.request_id;
  if (!id && (typeof request !== 'string' || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/u.test(request)))
    invalid('新建会员批次或套餐需要唯一请求编号');
  const path = id ? c.req.path : c.req.path + '/' + request;
  const result = await withTx(c.get('container'), async tx => {
    await acquireAdminAuthorityWriteBarrier(tx);
    await loadAdminAuthorityLiveActor(tx, identity, 'paid_membership.manage');
    if (!id) {
      const [prior] = await tx.select({ id: systemLog.id }).from(systemLog)
        .where(and(eq(systemLog.adminId, identity.id), eq(systemLog.path, path), eq(systemLog.type, 'paid_membership'))).limit(1);
      if (prior) invalid('请求已处理，请核对列表。历史卡密无法重新显示');
    }
    const service = new AdminPaidMembershipService(createContainerFromDb(tx));
    const saved = exporting ? await prepareCardDelivery(tx, identity, c.req.raw, c.env.APP_KEY, data)
      : operation === 'batch' ? await service.saveBatch(id, data)
      : operation === 'plan' ? await service.savePlan(id, data) : await service.setPlanStatus(id, 1);
    if (!saved.id || (id && id !== saved.id)) invalid('会员操作结果无法确认');
    const admin = c.get('adminInfo');
    const ticket = 'ticket' in saved && typeof saved.ticket === 'string' ? saved.ticket : null;
    if (exporting !== !!ticket) invalid('制卡凭据无法确认');
    await tx.insert(systemLog).values({
      adminId: identity.id, adminName: (admin?.realName || admin?.account || '').slice(0, 64),
      path, page: '/member', method: c.req.method, type: 'paid_membership',
      action: ticket ? deliveryReceipt(saved.id, ticket) : operation + ';id=' + saved.id,
      addTime: Math.floor(Date.now() / 1000),
    });
    if (ticket) await confirmCardDelivery(tx, identity, path, saved.id, ticket);
    else await loadAdminAuthorityLiveActor(tx, identity, 'paid_membership.manage');
    return saved;
  }).catch(adminAuthorityWriteError);
  if (exporting) return jsonOk(c, result, '制卡成功，请立即导出');
  return jsonOk(c, result, operation === 'batch' && !id ? '卡密只显示本次' : '操作成功');
}
export const batch = (c: C) => command(c, 'batch');
export const plan = (c: C) => command(c, 'plan');
export const removePlan = (c: C) => command(c, 'delete');

export async function exportCards(c: C) {
  const id = Number(c.req.param('id')), identity = actor(c);
  c.header('Referrer-Policy', 'no-referrer');
  assertConfirmedGet(c.req.raw, 'X-Admin-Confirmed', url => {
    if (url.search || url.hash || url.pathname !== '/adminapi/export/memberCard/' + id) invalid('制卡导出路径无效');
    return 'export-member-card:' + id;
  });
  const result = await withTx(c.get('container'), async tx => {
    await acquireAdminAuthorityWriteBarrier(tx);
    return redeemCardDelivery(tx, identity, c.req.raw, c.env.APP_KEY, id);
  }).catch(adminAuthorityWriteError);
  return jsonOk(c, result);
}
