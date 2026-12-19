import { and, eq, inArray, ne, sql } from 'drizzle-orm';
import type { Context, MiddlewareHandler } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import type { DbClient } from '@/lib/di';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { systemDise as page, systemLog } from '@/models/schema';
import { loadAdminAuthorityLiveActor, withAdminAuthorityWriteTx, type AdminAuthorityLiveActor } from '@/services/admin/AdminAuthorityWriteService';
import { pageTargets } from '@/services/admin/AdminDiyPageReferences';
import { recordLegacyMutation } from '@/services/admin/AdminLegacyMutationLog';
import { assertAdminLegacyProductReadDeadline } from '@/services/admin/AdminLegacyProductReadAuthority';
import { parseLevelActivationJson } from '@/services/admin/AdminLevelActivationInput';
import { hasAdminPermission } from '@/services/admin/AdminPermissionService';
import { lockDiseCatalogForMutation, themeDeadlines, themeHash } from '@/services/content/ThemeReadService';
import { ApiErrorCode, AuthException, HttpApiException, NotFoundException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';
import { normalizeAdminDiseJson, parseAdminDiseSaveInput, type AdminDiseSaveInput } from './AdminCrudController';
import { homeComponents } from './AdminLegacyDiyHomeController';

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

// PostgreSQL text cannot store NUL. A lone surrogate or an unbounded
// exponent must not be silently replaced during the UTF-8 / JSON round trip.
function assertLossless(value: unknown) {
  if (typeof value === 'string' && /[\u0000\p{Cs}]/u.test(value)) throw invalid();
  if (typeof value === 'number' && !Number.isFinite(value)) throw invalid();
  if (value && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      assertLossless(key);
      assertLossless(item);
    }
  }
}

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
    if (typeof raw.value === 'string') {
      const blocks = parseLevelActivationJson(raw.value);
      assertLossless(blocks);
      if (!Array.isArray(blocks) || blocks.length > 200 || blocks.some(block => !block || !homeComponents.has(block.name))
        || blocks.filter(block => block.name === 'pageFoot').length > 1) throw invalid();
    }
  } catch { throw invalid(); }
  return { id, key, expected: match?.[1] ?? '', body };
}

const ordinary = (id: number) => and(eq(page.id, id), ne(page.id, 1), eq(page.isDel, 0), eq(page.status, 0),
  eq(page.isDiy, 1), inArray(page.type, [1, 2]), eq(page.templateName, ''));
async function read(tx: DbClient, id: number) {
  const [row] = await tx.select().from(page).where(and(ordinary(id),
    sql`coalesce(octet_length(${page.value}),0)<=2000000 AND coalesce(octet_length(${page.content}),0)<=2000000`)).for('update');
  return row;
}
async function assertReferences(tx: DbClient, id: number, value: string | undefined) {
  if (!value) return;
  const targets = [...pageTargets(JSON.parse(value))];
  if (!targets.length) return;
  if (targets.length > 200 || targets.includes(id)) throw conflict();
  const rows = await tx.select({ id: page.id }).from(page).where(and(inArray(page.id, targets),
    eq(page.isDel, 0), eq(page.isDiy, 1), inArray(page.type, [1, 2])));
  if (rows.length !== targets.length) throw conflict();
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
    const current = await read(tx, body.id);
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
  const result = await withAdminAuthorityWriteTx(c.get('container'), actor, grant, async (tx, live) => {
    platform(live);
    await themeDeadlines(tx);
    await lockDiseCatalogForMutation(tx);
    const path = '/diy/save/' + command.key;
    const receipts = () => tx.select().from(systemLog).where(and(eq(systemLog.adminId, actor.id),
      eq(systemLog.type, audit.type), eq(systemLog.path, path))).limit(2);
    const fingerprint = await themeHash([audit.type, actor, command]);
    const action = async (row: Row) => row.id + ':' + await themeHash([fingerprint, row]);
    const prior = await receipts();
    const replayed = prior.length !== 0;
    let id: number;
    if (replayed) {
      const target = /^([1-9]\d{0,9}):[a-f0-9]{64}$/u.exec(prior[0].action);
      if (!target || prior.length !== 1 || Number(target[1]) > 2147483647) throw conflict();
      id = Number(target[1]);
    } else {
      const written = await persist(tx, command.body, command.expected);
      id = written.id;
      await recordLegacyMutation(tx, { ...audit, adminId: actor.id, path, action: await action(written) });
    }
    const row = await read(tx, id), logs = await receipts();
    if (!row || logs.length !== 1 || logs[0].action !== await action(row) || logs[0].method !== audit.method
      || logs[0].page !== audit.page || logs[0].merchantId || logs[0].storeId || logs[0].ip || logs[0].adminName) throw conflict();
    await assertReferences(tx, id, command.body.value);
    platform(await loadAdminAuthorityLiveActor(tx, actor, grant));
    await assertAdminLegacyProductReadDeadline(tx, actor);
    return { id, version: row.version, update_time: row.updateTime, request_id: command.key, replayed };
  });
  return jsonOk(c, result, '保存成功');
}
