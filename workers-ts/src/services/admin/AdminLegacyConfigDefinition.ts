import { createHmac } from 'node:crypto';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { systemConfig as config, systemConfigTab as tab } from '@/models/schema';
import { ApiErrorCode, AuthException, HttpApiException, NotFoundException, ValidateException } from '@/utils/errors';
import { loadAdminAuthorityLiveActor, loadAdminAuthorityReadActor, withAdminAuthorityWriteTx,
  type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { configClassInteger as integer, configClassQuery } from './AdminConfigClassInput';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { hasAdminPermission } from './AdminPermissionService';
import { adminReadSnapshot } from './AdminReadSnapshot';

// Only the presentation subset of the identified system tab. Never interpret stored form fragments or render config values.
const captions = new Map([
  ['site_name', '站点名称'], ['site_logo', '站点标志'], ['seo_title', '搜索标题'], ['site_logo_square', '方形站点标志'],
  ['login_logo', '登录标志'], ['wap_login_logo', '移动端登录标志'], ['record_No', '备案号'], ['ico_path', '站点图标'],
]);
const tabId = 26;
const view = 'config_definition.view', manage = 'config_definition.manage';
const conflict = () => new HttpApiException('配置字段已变化或存在重复定义，请重新核对', 409, 409);
const missing = () => new NotFoundException('站点展示配置字段不可用');
function authorize(live: AdminAuthorityLiveActor, write: boolean) {
  if (live.divisionId || (live.level !== 0 && !hasAdminPermission(live.keys, write ? 'config.manage' : 'config.view')))
    throw new AuthException('无权管理平台展示字段', ApiErrorCode.ERR_AUTH);
}

async function catalog(db: DbClient, lock: boolean) {
  const parent = db.select({ version: sql<string>`xmin::text` }).from(tab)
    .where(and(eq(tab.id, tabId), eq(tab.isStore, 0), eq(tab.type, 0), eq(tab.status, 1)));
  const [scope] = await (lock ? parent.for('share', { noWait: true }) : parent);
  if (!scope) throw missing();
  // An identical key in a different tab is also a duplicate. A sort change must never switch the runtime winner.
  const rows = await db.select({ id: config.id, menu_name: config.menuName, config_tab_id: config.configTabId,
    sort: config.sort, status: config.status, version: sql<string>`xmin::text`,
    fixed: lock ? sql<string>`encode(sha256(convert_to((to_jsonb(${config})-'sort'-'status')::text,'UTF8')),'hex')`
      : sql<string>`''`,
  }).from(config).where(and(eq(config.isStore, 0), inArray(config.menuName, [...captions.keys()])))
    .orderBy(config.id).limit(captions.size + 1);
  if (rows.length > captions.size || new Set(rows.map(row => row.menu_name)).size !== rows.length) throw conflict();
  const local = rows.filter(row => row.config_tab_id === tabId);
  if (local.some(row => row.id < 1 || (row.status !== 0 && row.status !== 1))) throw conflict();
  return { scope, rows, local };
}

type Catalog = Awaited<ReturnType<typeof catalog>>;
function projection(actor: AdminAuthorityActor, key: string, data: Catalog, row: Catalog['local'][number]) {
  const { id, menu_name, config_tab_id, sort, status } = row;
  const revision = createHmac('sha256', key).update(JSON.stringify(['config.presentation.v1', actor.id, actor.authVersion,
    actor.expiresAt, data.scope, id, menu_name, config_tab_id, sort, status, row.version])).digest('hex');
  return { id, menu_name, config_tab_id, sort, status, info: captions.get(menu_name)!, revision };
}

export function readConfigDefinitions(container: Container, actor: AdminAuthorityActor, key: string,
  params: URLSearchParams, id?: number) {
  const q = configClassQuery(params, id ? [] : ['page', 'limit', 'config_tab_id', 'status', 'menu_name']);
  const page = integer(q.page ?? 1, '页码', false, 10000), limit = integer(q.limit ?? 20, '每页数量', false, 100);
  const status = q.status === undefined ? undefined : integer(q.status, '字段状态', true, 1);
  if ((q.config_tab_id !== undefined && q.config_tab_id !== String(tabId))
    || (q.menu_name !== undefined && !captions.has(q.menu_name))) throw new ValidateException('仅支持站点展示字段');
  return adminReadSnapshot(container, async ({ db }) => {
    authorize(await loadAdminAuthorityReadActor(db, actor, id ? manage : view), !!id);
    const data = await catalog(db, false);
    await assertAdminLegacyProductReadDeadline(db, actor);
    if (id) {
      const row = data.local.find(r => r.id === id);
      if (!row) throw missing();
      const item = projection(actor, key, data, row);
      return { title: '编辑展示顺序 · ' + item.info, method: 'PUT', action: 'setting/config/' + id, status: true, rules: [
        { type: 'hidden', field: 'revision', value: item.revision },
        { type: 'inputNumber', field: 'sort', title: '排序', value: item.sort, props: { min: 0, max: 2147483647 } },
      ] };
    }
    const items = data.local.filter(r => (status === undefined || r.status === status) && (!q.menu_name || r.menu_name === q.menu_name))
      .sort((a, b) => b.sort - a.sort || b.id - a.id);
    return { count: items.length, list: items.slice((page - 1) * limit, page * limit).map(r => projection(actor, key, data, r)) };
  });
}

type Change = { field: 'sort' | 'status'; value: number; revision: string };
export function updateConfigDefinition(container: Container, actor: AdminAuthorityActor, key: string, id: number, change: Change) {
  const { field, revision } = change;
  const value = integer(change.value, '展示字段', true, field === 'status' ? 1 : 2147483647);
  if (!/^[a-f0-9]{64}$/u.test(revision)) throw new ValidateException('请提交展示字段版本');
  return withAdminAuthorityWriteTx(container, actor, manage, async (tx, live) => {
    authorize(live, true);
    // Prevent concurrent insertions for the same key. No schema uniqueness constraint exists for imported rows.
    await tx.execute(sql`LOCK TABLE ONLY public.system_config IN SHARE ROW EXCLUSIVE MODE NOWAIT`);
    const before = await catalog(tx, true);
    const row = before.local.find(r => r.id === id);
    if (!row) throw missing();
    if (projection(actor, key, before, row).revision !== revision) throw conflict();
    const changed = row[field] !== value;
    let result = before;
    if (changed) {
      const updated = await tx.update(config).set(field === 'sort' ? { sort: value } : { status: value })
        .where(and(eq(config.id, id), eq(config.isStore, 0), eq(config.configTabId, tabId), eq(config.menuName, row.menu_name)))
        .returning({ id: config.id });
      if (updated.length !== 1 || updated[0].id !== id) throw conflict();
      await recordLegacyMutation(tx, { adminId: actor.id, path: field === 'sort' ? '/setting/config/:id' : '/setting/config/set_status/:id/:status',
        page: '站点展示字段', type: 'config_definition', method: 'PUT', action: [id, field, row[field], value].join(':') });
      result = await catalog(tx, true);
      const expected = before.rows.map(item => item.id === id ? { ...item, [field]: value } : item);
      const saved = result.rows.map(item => item.id === id ? { ...item, version: row.version } : item);
      if (result.scope.version !== before.scope.version || JSON.stringify(expected) !== JSON.stringify(saved)) throw conflict();
    }
    authorize(await loadAdminAuthorityLiveActor(tx, actor, manage), true);
    await assertAdminLegacyProductReadDeadline(tx, actor);
    return { ...projection(actor, key, result, result.local.find(r => r.id === id)!), changed };
  });
}
