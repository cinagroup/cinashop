import { and, eq, sql } from 'drizzle-orm';
import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import type { DbClient } from '@/lib/di';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { systemDise as page, systemLog } from '@/models/schema';
import { loadAdminAuthorityLiveActor, withAdminAuthorityWriteTx, type AdminAuthorityLiveActor } from '@/services/admin/AdminAuthorityWriteService';
import { recordLegacyMutation } from '@/services/admin/AdminLegacyMutationLog';
import { assertAdminLegacyProductReadDeadline } from '@/services/admin/AdminLegacyProductReadAuthority';
import { hasAdminPermission } from '@/services/admin/AdminPermissionService';
import { parseLevelActivationJson } from '@/services/admin/AdminLevelActivationInput';
import { lockDiseCatalogForMutation, themeDeadlines, themeHash } from '@/services/content/ThemeReadService';
import { ApiErrorCode, AuthException, HttpApiException, NotFoundException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';
import { normalizeAdminDiseJson } from './AdminCrudController';

const grant = 'diy_home.manage';
const audit = { type: 'diy_home', page: '使用DIY模板', method: 'PUT' };
const conflict = () => new HttpApiException('首页或模板已变化，请重新核对', 409, 409);
function platform(live: AdminAuthorityLiveActor) {
  if (live.divisionId !== 0 || (live.level !== 0 && !hasAdminPermission(live.keys, 'dise.manage')))
    throw new AuthException('无权切换平台首页', ApiErrorCode.ERR_AUTH);
}

const version = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_-]{1,255}$/u.test(v);
function input(id: number, body: Record<string, unknown>) {
  const { status, expected_version: expected, current_id: current, current_version: previous, request_id: request } = body;
  if (Object.keys(body).length !== 5 || status !== 1 || !version(expected)
    || typeof current !== 'number' || !Number.isInteger(current) || current < 0 || current > 2147483647 || current === id
    || typeof previous !== 'string' || (current ? !version(previous) : previous !== '')
    || typeof request !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(request))
    throw new ValidateException('请确认启用目标、当前首页、两个版本和唯一请求号');
  return { id, expected, current, previous, request };
}

// Keep this set paired with the public renderer (checked against the client in the HTTP suite).
export const homeComponents = new Set([
  'homeComb', 'headerSerch', 'userInfor', 'newVip', 'articleList', 'bargain', 'blankPage', 'combination',
  'coupon', 'customerService', 'goodList', 'guide', 'liveBroadcast', 'menus', 'news', 'pictureCube',
  'promotionList', 'richText', 'seckill', 'swiperBg', 'swipers', 'tabNav', 'titles', 'ranking', 'presale',
  'pointsMall', 'videos', 'signIn', 'hotspot', 'follow', 'community', 'activeParty', 'pageFoot',
]);

function publishable(raw: string | null) {
  try {
    if (!raw) throw conflict();
    const blocks = parseLevelActivationJson(raw);
    if (!Array.isArray(blocks) || blocks.length > 200 || normalizeAdminDiseJson(raw) !== JSON.stringify(blocks)) throw conflict();
    let visible = false, footers = 0;
    for (const block of blocks) {
      if (!block || !homeComponents.has(block.name)) throw conflict();
      if (block.name === 'pageFoot') footers++;
      else if ([undefined, false, 0, '0', 'false'].includes(block.isHide)) visible = true;
    }
    if (!visible || footers > 1) throw conflict();
  } catch { throw conflict(); }
}

// V2 includes every active type-1 row, even ones that other readers skip.
async function activeId(tx: DbClient) {
  const rows = await tx.select({ id: page.id }).from(page).where(and(eq(page.type, 1), eq(page.status, 1))).limit(2);
  if (rows.length > 1 || (rows.length && rows[0].id < 1)) throw conflict();
  return rows[0]?.id ?? 0;
}

async function read(tx: DbClient, id: number, target: boolean) {
  const [row] = await tx.select({
    id: page.id, status: page.status, version: page.version, updateTime: page.updateTime, template: page.templateName,
    value: sql<string | null>`CASE WHEN octet_length(${page.value}) <= 2000000 THEN ${page.value} END`,
    fingerprint: sql<string>`encode(sha256(convert_to((to_jsonb(${page})-'status'-'version'-'update_time')::text,'UTF8')),'hex')`,
  }).from(page).where(and(eq(page.id, id), eq(page.type, 1), eq(page.isDiy, 1), eq(page.isDel, 0))).for('update');
  if (!row || !['', 'default'].includes(row.template)) {
    if (target) throw new NotFoundException('没有可用的首页模板');
    throw conflict();
  }
  if (target) publishable(row.value);
  const { status, version, updateTime, fingerprint } = row;
  return { id, status, version, updateTime, fingerprint };
}

type State = Awaited<ReturnType<typeof read>>;
async function switchRow(tx: DbClient, row: State, status: 0 | 1) {
  const updateTime = Math.max(row.updateTime + 1, Math.floor(Date.now() / 1000));
  if (updateTime > 2147483647) throw conflict();
  const version = Date.now().toString(36) + '-' + crypto.randomUUID();
  const [saved] = await tx.update(page).set({ status, version, updateTime }).where(and(
    eq(page.id, row.id), eq(page.version, row.version), eq(page.status, 1 - status),
  )).returning({ id: page.id });
  if (saved?.id !== row.id) throw conflict();
  return { ...row, status, version, updateTime };
}

export async function activate(c: Context<AppHonoEnv>) {
  const actor = { id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0 };
  const command = input(Number(c.req.param('id')), await legacyWriteBody(c.req.raw, 4096));
  const { id, expected, current, previous, request } = command;
  const result = await withAdminAuthorityWriteTx(c.get('container'), actor, grant, async (tx, live) => {
    platform(live);
    await themeDeadlines(tx);
    await lockDiseCatalogForMutation(tx);
    const path = '/diy/set_status/' + request;
    const receipts = () => tx.select().from(systemLog).where(and(eq(systemLog.adminId, actor.id),
      eq(systemLog.type, audit.type), eq(systemLog.path, path))).limit(2);
    const replayed = (await receipts()).length > 0;
    if (await activeId(tx) !== (replayed ? id : current)) throw conflict();
    const target = await read(tx, id, true);
    const old = current ? await read(tx, current, false) : null;
    const action = async (next: State, prior: State | null) => id + ':' +
      await themeHash([audit.type, actor, command, next, prior]);
    if (!replayed) {
      if (target.status !== 0 || target.version !== expected || (old && old.version !== previous)) throw conflict();
      const prior = old && await switchRow(tx, old, 0);
      const next = await switchRow(tx, target, 1);
      await recordLegacyMutation(tx, { ...audit, adminId: actor.id, path, action: await action(next, prior) });
    }
    // Include audit-trigger side effects and refuse stale replays after either page changes.
    const logs = await receipts();
    const saved = await read(tx, id, true);
    const prior = current ? await read(tx, current, false) : null;
    if (await activeId(tx) !== id || saved.status !== 1 || (prior && prior.status !== 0)
      || logs.length !== 1 || logs[0].action !== await action(saved, prior) || logs[0].method !== audit.method
      || logs[0].page !== audit.page || logs[0].merchantId || logs[0].storeId) throw conflict();
    platform(await loadAdminAuthorityLiveActor(tx, actor, grant));
    await assertAdminLegacyProductReadDeadline(tx, actor);
    return { id, version: saved.version, update_time: saved.updateTime, previous_id: current,
      previous_version: prior?.version ?? '', request_id: request, replayed };
  });
  return jsonOk(c, result, '首页已切换');
}
