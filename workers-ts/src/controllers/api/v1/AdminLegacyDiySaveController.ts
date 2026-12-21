import { and, eq } from 'drizzle-orm';
import type { Context, MiddlewareHandler } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import type { DbClient } from '@/lib/di';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { systemDise as page } from '@/models/schema';
import { type AdminAuthorityLiveActor } from '@/services/admin/AdminAuthorityWriteService';
import { assertLossless, checkedLayout, ordinary, readOrdinaryPage } from '@/services/admin/AdminDiyLayout';
import { mutateDiyLayout } from '@/services/admin/AdminDiyLayoutMutation';
import { parseLevelActivationJson } from '@/services/admin/AdminLevelActivationInput';
import { hasAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode, AuthException, HttpApiException, NotFoundException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';
import { normalizeAdminDiseJson, parseAdminDiseSaveInput, type AdminDiseSaveInput } from './AdminCrudController';

const grant = 'diy_save.manage';
const audit = { type: 'diy_save', method: 'POST', page: '保存和修改页面' };
const conflict = () => new HttpApiException('页面、引用或保存请求已变化，请重新核对', 409, 409);
const invalid = () => new ValidateException('请核对普通装修页的保存参数、组件和原版本');
type Row = typeof page.$inferSelect;
function platform(live: AdminAuthorityLiveActor) {
  if (live.divisionId !== 0 || (live.level !== 0 && !hasAdminPermission(live.keys, 'dise.manage')))
    throw new AuthException('无权保存平台装修页面', ApiErrorCode.ERR_AUTH);
}

export const exact: MiddlewareHandler<AppHonoEnv> = async (c, next) => {
  c.header('Cache-Control', 'private, no-store');
  c.header('Pragma', 'no-cache');
  const url = new URL(c.req.url), id = c.req.param('id');
  if ((id !== undefined && (!/^[1-9]\d{0,9}$/u.test(id) || Number(id) > 2147483647))
    || url.search || url.pathname !== '/adminapi/diy/save' + (id === undefined ? '' : '/' + id)) throw invalid();
  await next();
};

async function input(c: Context<AppHonoEnv>) {
  const id = Number(c.req.param('id') ?? 0);
  const headers = c.req.raw.headers, key = headers.get('idempotency-key');
  const match = /^"([A-Za-z0-9_-]{1,255})"$/u.exec(headers.get('if-match') ?? '');
  if (!key || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u.test(key)
    || (id ? !match : headers.has('if-match')) || ['x-store-id', 'x-supplier-id', 'x-merchant-id', 'x-tenant-id']
      .some(name => headers.has(name))) throw invalid();
  const raw = await legacyWriteBody(c.req.raw, 4_100_000);
  assertLossless(raw);
  if (Object.hasOwn(raw, 'id') && (!id || raw.id !== id)) throw invalid();
  if (id) raw.id = id;
  // The shared editor parser owns appearance, media normalization, allowed
  // fields and byte limits. Reject duplicates inside the embedded JSON too.
  let body: AdminDiseSaveInput;
  try {
    body = parseAdminDiseSaveInput(raw);
    if (body.mode === 'update' && body.status !== undefined && body.status !== 0) throw invalid();
    if (typeof raw.value === 'string') checkedLayout(raw.value);
  } catch { throw invalid(); }
  return { id, key, expected: match?.[1] ?? '', body };
}

async function persist(tx: DbClient, body: AdminDiseSaveInput, expected: string): Promise<Row> {
  const version = crypto.randomUUID(), now = Math.floor(Date.now() / 1000);
  const appearance = { isShow: body.isShow, isBgColor: body.isBgColor, isBgPic: body.isBgPic,
    colorPicker: body.colorPicker, bgPic: body.bgPic, bgTabVal: body.bgTabVal };
  const changes = { ...appearance, name: body.name, title: body.title, value: body.value, content: body.content };
  let intended: Omit<Row, 'id'>;
  let result: Row | undefined;
  if (body.mode === 'create') {
    intended = {
      name: body.name, title: body.title ?? body.name, value: body.value, content: body.content ?? '',
      version, addTime: now, updateTime: now, isDiy: 1, type: 1, isDel: 0, templateName: '', status: 0, isShow: 0,
      isBgColor: body.isBgColor ?? 0, isBgPic: body.isBgPic ?? 0, colorPicker: body.colorPicker ?? '',
      bgPic: body.bgPic ?? '', bgTabVal: body.bgTabVal ?? 0, coverImage: '', defaultValue: null, orderStatus: 0,
      myBannerStatus: 1, menuStatus: 1, serviceStatus: 1,
    };
    [result] = await tx.insert(page).values(intended).returning();
  } else {
    const current = await readOrdinaryPage(tx, body.id);
    if (!current) throw new NotFoundException('没有可修改的普通页面');
    if (current.version !== expected || current.updateTime >= 2147483647) throw conflict();
    if (body.value === undefined) {
      try {
        if (!current.value || !Array.isArray(parseLevelActivationJson(current.value))) throw conflict();
        normalizeAdminDiseJson(current.value);
      } catch { throw conflict(); }
    }
    // Metadata-only saves retain the original component bytes, including
    // unknown imported extensions. Never write the validator's copy back.
    const patch = Object.fromEntries(Object.entries(changes).filter(([, value]) => value !== undefined));
    const updateTime = Math.max(now, current.updateTime + 1);
    intended = { ...current, ...patch, version, updateTime };
    if (intended.content === intended.value) throw invalid();
    [result] = await tx.update(page).set({ ...patch, version, updateTime })
      .where(and(ordinary(body.id), eq(page.version, expected))).returning();
  }
  if (!result || result.id <= 1) throw conflict();
  for (const key of Object.keys(intended) as (keyof typeof intended)[]) {
    if (result[key] !== intended[key]) throw conflict();
  }
  return result;
}

export async function save(c: Context<AppHonoEnv>) {
  const actor = { id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0 };
  const command = await input(c);
  const result = await mutateDiyLayout(c.get('container'), actor, {
    command, grant, prefix: '/diy/save/', audit, platform,
    persist: tx => persist(tx, command.body, command.expected),
    references: () => command.body.value,
  });
  return jsonOk(c, result, '保存成功');
}
