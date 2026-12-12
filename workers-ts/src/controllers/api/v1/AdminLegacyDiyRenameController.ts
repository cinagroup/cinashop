import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import type { DbClient } from '@/lib/di';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { systemDise as page, systemLog } from '@/models/schema';
import { loadAdminAuthorityLiveActor, withAdminAuthorityWriteTx } from '@/services/admin/AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from '@/services/admin/AdminLegacyProductReadAuthority';
import { parseLevelActivationJson } from '@/services/admin/AdminLevelActivationInput';
import { lockDiseCatalogForMutation, themeDeadlines, themeHash } from '@/services/content/ThemeReadService';
import { ApiErrorCode, AuthException, HttpApiException, NotFoundException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';
import { adminDiseDeletionProtectionReason, normalizeAdminDiseJson, parseAdminDiseSaveInput } from './AdminCrudController';

const grant = 'dise.manage';
const audit = { type: 'diy_rename', path: '/adminapi/diy/update/name/:id', method: 'POST', page: '装修页面重命名' };
const conflict = () => new HttpApiException('页面已变化或不可编辑，请重新核对', 409, 409);

function input(id: number, body: Record<string, unknown>) {
  const { name, expected_version: expected } = body;
  if (Object.keys(body).length !== 2 || typeof name !== 'string' || /[<>\p{Cc}\p{Cs}]/u.test(name)
    || typeof expected !== 'string' || !expected || expected !== expected.trim() || [...expected].length > 255
    || /[\p{Cc}\p{Cs}]/u.test(expected)) throw new ValidateException('需要页面名称和原版本');
  const parsed = parseAdminDiseSaveInput({ id, name });
  if (!parsed.name) throw new ValidateException('页面名称不能为空');
  return { id, name: parsed.name, expected };
}

function platform(divisionId: number) {
  if (divisionId !== 0) throw new AuthException('仅限平台管理员', ApiErrorCode.ERR_AUTH);
}

// The normal author creates disabled pages with an empty template. Never
// reinterpret a reserved, ambiguous or already published row as such a page.
const draft = (id: number) => and(eq(page.id, id), eq(page.isDel, 0), eq(page.status, 0),
  inArray(page.type, [1, 2]), eq(page.isDiy, 1), eq(page.templateName, ''));

const metadata = {
  id: page.id, name: page.name, version: page.version, updateTime: page.updateTime,
  unchanged: sql<string>`encode(sha256(convert_to((to_jsonb(${page})-'name'-'version'-'update_time')::text, 'UTF8')), 'hex')`,
};

async function change(tx: DbClient, adminId: number, { id, name, expected }: ReturnType<typeof input>) {
  await themeDeadlines(tx);
  await lockDiseCatalogForMutation(tx);
  const [row] = await tx.select({
    ...metadata, status: page.status, type: page.type, isDiy: page.isDiy, templateName: page.templateName,
    value: sql<string | null>`CASE WHEN octet_length(${page.value})<=2000000 THEN ${page.value} END`,
  }).from(page).where(draft(id)).for('update');
  if (!row || adminDiseDeletionProtectionReason(row)) throw new NotFoundException('没有可重命名的页面');
  // Validate with the same guard as a metadata-only editor save. Never write
  // its canonicalized result back over imported component data.
  try {
    if (!row.value || !Array.isArray(parseLevelActivationJson(row.value))) throw conflict();
    normalizeAdminDiseJson(row.value);
  } catch { throw conflict(); }

  const action = async (version: string) => JSON.stringify({
    id, version, previous: await themeHash(['diy-rename', adminId, id, expected]),
  });
  if (row.version !== expected) {
    // Only this actor's identical completed change can replay a stale version.
    if (row.name !== name) throw conflict();
    const [receipt] = await tx.select({ id: systemLog.id }).from(systemLog).where(and(
      eq(systemLog.adminId, adminId), eq(systemLog.type, audit.type), eq(systemLog.method, audit.method),
      eq(systemLog.page, audit.page), eq(systemLog.path, audit.path), eq(systemLog.action, await action(row.version)),
    )).limit(1);
    if (!receipt) throw conflict();
  }
  if (row.name === name) return { id, version: row.version, update_time: row.updateTime };
  const now = Math.floor(Date.now() / 1000), updateTime = Math.max(row.updateTime + 1, now);
  if (updateTime > 2147483647) throw conflict();
  const version = Date.now().toString(36) + '-' + crypto.randomUUID();
  const [changed] = await tx.update(page).set({ name, version, updateTime })
    .where(and(draft(id), eq(page.version, expected))).returning({ id: page.id });
  if (changed?.id !== id) throw conflict();
  const record = { ...audit, adminId, action: await action(version), addTime: now };
  const [inserted] = await tx.insert(systemLog).values(record).returning({ id: systemLog.id });
  if (!inserted) throw Error('页面重命名审计失败');
  await tx.execute(sql`SET CONSTRAINTS ALL IMMEDIATE`);
  const [log] = await tx.select().from(systemLog).where(eq(systemLog.id, inserted.id));
  if (!log || (Object.keys(record) as (keyof typeof record)[]).some(key => log[key] !== record[key])
    || log.storeId || log.merchantId || log.ip || log.adminName) throw Error('页面重命名审计异常');
  const [saved] = await tx.select(metadata).from(page).where(draft(id));
  if (!saved || saved.name !== name || saved.version !== version || saved.updateTime !== updateTime
    || saved.unchanged !== row.unchanged) throw conflict();
  return { id, version, update_time: updateTime };
}

export async function rename(c: Context<AppHonoEnv>) {
  const actor = { id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0 };
  const data = input(Number(c.req.param('id')), await legacyWriteBody(c.req.raw, 4096));
  const result = await withAdminAuthorityWriteTx(c.get('container'), actor, grant, async (tx, live) => {
    platform(live.divisionId);
    const receipt = await change(tx, live.id, data);
    platform((await loadAdminAuthorityLiveActor(tx, actor, grant)).divisionId);
    await assertAdminLegacyProductReadDeadline(tx, actor);
    return receipt;
  });
  return jsonOk(c, result, '更新成功');
}
