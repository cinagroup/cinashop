import type { Context } from 'hono';
import { and, eq } from 'drizzle-orm';
import type { AppVariables, Env } from '@/env';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { wechatQrcode } from '@/models/schema';
import { adminReadSnapshot } from '@/services/admin/AdminReadSnapshot';
import { WechatQrcodeAdminService } from '@/services/wechat/WechatQrcodeAdminService';
import { NotFoundException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

type C = Context<{ Bindings: Env; Variables: AppVariables }>;

function integer(value: unknown, min: number, max = 2_147_483_647) {
  if ((typeof value !== 'number' && typeof value !== 'string') || !/^(0|[1-9][0-9]{0,9})$/u.test(String(value))
    || Number(value) < min || Number(value) > max) throw new ValidateException('渠道码参数无效');
  return Number(value);
}

function query(c: C, keys: string[]) {
  const params = new URL(c.req.url).searchParams;
  for (const key of params.keys()) if (!keys.includes(key)) throw new ValidateException('渠道码查询参数无效');
  return Object.fromEntries(params);
}

function page(c: C, extra: string[] = []) {
  const values = query(c, ['page', 'limit', ...extra]);
  const page = integer(values.page ?? 1, 1, 10_000), limit = integer(values.limit ?? 20, 1, 100);
  if ((page - 1) * limit > 10_000) throw new ValidateException('渠道码查询范围过大');
  return values;
}

// Keep only public image paths. A cached provider URL can contain a ticket,
// signed query parameters or a private attachment, none of which belong here.
function publicImage(value: string) {
  if (!value || /[\s\\%?#\p{Cc}]/u.test(value) || !/^(?:\/(?!\/)|https:\/\/)/iu.test(value)) return '';
  try {
    const parsed = new URL(value, 'https://public.invalid');
    if (parsed.username || parsed.password || /(?:^|\.)r2\.cloudflarestorage\.com$/iu.test(parsed.hostname)
      || /^\/(?:api\/assets|r2|attachments)(?:\/|$)/iu.test(parsed.pathname)) return '';
    return value;
  } catch { return ''; }
}

export async function saveCategory(c: C) {
  const body = await legacyWriteBody(c.req.raw, 2048);
  if (Object.keys(body).some(key => !['id', 'cate_name'].includes(key)) ||
      typeof body.cate_name !== 'string' || /[\p{Cc}\uD800-\uDFFF]/u.test(body.cate_name))
    throw new ValidateException('渠道码分类参数无效');
  if (body.id !== undefined) integer(body.id, 0);
  return jsonOk(c, await new WechatQrcodeAdminService(c.get('container'), c.env).saveCategory(body), '保存成功');
}

export async function deleteCategory(c: C) {
  if (c.req.raw.body !== null) throw new ValidateException('删除操作不接受请求体');
  await new WechatQrcodeAdminService(c.get('container'), c.env).deleteCategory(c.req.param('id'));
  return jsonOk(c, null, '删除成功');
}

// Only the path identifies the target and the desired state. Neither command
// saves reply content nor invokes the provider to issue or refresh a code.
function channelCommand(c: C) {
  const request = c.req.raw;
  if (/[?#]/u.test(request.url) || request.body !== null || request.headers.has('transfer-encoding')
    || (request.headers.get('content-length') ?? '0') !== '0')
    throw new ValidateException('渠道码操作不接受查询参数或请求体');
  return new WechatQrcodeAdminService(c.get('container'), c.env);
}

export async function deleteChannel(c: C) {
  await channelCommand(c).deleteChannel(c.req.param('id'));
  return jsonOk(c, null, '删除成功');
}

export async function setChannelStatus(c: C) {
  await channelCommand(c).setChannelStatus(c.req.param('id'), c.req.param('status'));
  return jsonOk(c, null, '设置成功');
}

export async function channelList(c: C) {
  const values = page(c, ['name', 'cate_id', 'status']);
  if (values.status) integer(values.status, 0, 1);
  if (values.cate_id) integer(values.cate_id, 1);
  if (values.name) {
    if (values.name.length > 255) throw new ValidateException('渠道码名称过长');
    values.name = values.name.replace(/[\\%_]/gu, '\\$&');
  }
  const result = await adminReadSnapshot(c.get('container'), db => new WechatQrcodeAdminService(db, c.env).channelList(values));
  return jsonOk(c, { count: result.count, list: result.list.map(row => ({
    ...row, image: publicImage(row.image), avatar: publicImage(row.avatar),
  })) });
}

// Unlike an unrestricted historical report, these routes only admit a current
// non-deleted channel from the same snapshot as the visitor or statistics rows.
function report<T>(c: C, run: (service: WechatQrcodeAdminService, qid: number) => Promise<T>) {
  const qid = Number(c.req.param('qid'));
  return adminReadSnapshot(c.get('container'), async db => {
    const [row] = await db.db.select({ id: wechatQrcode.id }).from(wechatQrcode)
      .where(and(eq(wechatQrcode.id, qid), eq(wechatQrcode.isDel, 0))).limit(1);
    if (!row) throw new NotFoundException('渠道码不存在');
    return run(new WechatQrcodeAdminService(db, c.env), qid);
  });
}

export async function channelUsers(c: C) {
  const values = page(c);
  const result = await report(c, (service, qid) => service.userList(qid, values));
  return jsonOk(c, { count: result.count, list: result.list.map(row => ({
    ...row, avatar: row.avatar === null ? null : publicImage(row.avatar),
  })) });
}

export async function statistics(c: C) {
  const values = query(c, ['time']);
  if (values.time) {
    const match = /^(\d{4}-\d{2}-\d{2})\s*(?:-|~|,|至)\s*(\d{4}-\d{2}-\d{2})$/u.exec(values.time.trim());
    if (!match || match.slice(1).some(day => {
      const date = new Date(day + 'T00:00:00Z');
      return !Number.isFinite(date.valueOf()) || date.toISOString().slice(0, 10) !== day;
    })) throw new ValidateException('统计日期无效');
  }
  return jsonOk(c, await report(c, (service, qid) => service.statistics(qid, values)));
}
