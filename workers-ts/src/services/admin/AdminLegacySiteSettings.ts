import { createHmac } from 'node:crypto';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { PgTransaction } from 'drizzle-orm/pg-core';
import type { Env } from '@/env';
import type { Container, DbClient } from '@/lib/di';
import { systemConfig as config, systemConfigTab as tab, systemLog } from '@/models/schema';
import { normalizeOutRequestKey } from '@/services/out/OutIdempotency';
import { normalizeConfigScalar } from '@/utils/config';
import { ApiErrorCode, AuthException, HttpApiException, NotFoundException, ValidateException } from '@/utils/errors';
import { loadAdminAuthorityLiveActor, loadAdminAuthorityReadActor, withAdminAuthorityWriteTx,
  type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { textFields, validSiteText } from './AdminLegacyConfigDefinition';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { hasAdminPermission } from './AdminPermissionService';
import { adminReadSnapshot } from './AdminReadSnapshot';

const action = 'setting/config/save_basics', grant = 'site_text.manage', page = '站点名称与备案号', type = 'site_text';
const invalid = () => new ValidateException('请提交完整的站点名称与备案号表单');
const conflict = () => new HttpApiException('站点文字或表单已变化，请重新核对', 409, 409);
const sign = (key: string, data: unknown) => createHmac('sha256', key).update(JSON.stringify(data)).digest('hex');

function authorize(live: AdminAuthorityLiveActor) {
  if (live.divisionId || (live.level !== 0 && !hasAdminPermission(live.keys, 'config.manage')))
    throw new AuthException('无权管理站点文字', ApiErrorCode.ERR_AUTH);
}

export function parseSiteTextSave(input: unknown) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw invalid();
  const { tab_id, request_id, revision, site_name, record_No } = input as Record<string, unknown>;
  if (Object.keys(input).length !== 5 || tab_id !== 26 || typeof revision !== 'string' || !/^[a-f0-9]{64}$/u.test(revision)
    || !validSiteText(site_name, false) || !validSiteText(record_No, true)) throw invalid();
  return { requestId: normalizeOutRequestKey(request_id), revision, values: { site_name, record_No } };
}

async function source(db: DbClient, actor: AdminAuthorityActor, key: string, lock: boolean) {
  const parent = db.select({ version: sql<string>`xmin::text` }).from(tab)
    .where(and(eq(tab.id, 26), eq(tab.isStore, 0), eq(tab.type, 0), eq(tab.status, 1)));
  const [scope] = await (lock ? parent.for('share', { noWait: true }) : parent);
  if (!scope) throw new NotFoundException('站点配置分类不可用');
  // Runtime reads by global key, even for a hidden or differently classified duplicate.
  const fields = await db.select({ id: config.id, name: config.menuName, status: config.status, tab: config.configTabId,
    value: config.value, sort: config.sort, version: sql<string>`xmin::text`,
    metadata: sql<string>`encode(sha256(convert_to((to_jsonb(${config})-'value')::text,'UTF8')),'hex')`,
  }).from(config).where(and(eq(config.isStore, 0), inArray(config.menuName, [...textFields]))).limit(textFields.length + 1);
  if (fields.length !== textFields.length) throw conflict();
  const rows = textFields.map(name => {
    const row = fields.find(field => field.name === name);
    if (!row || row.id <= 0 || row.status !== 1 || row.tab !== 26) throw conflict();
    const value = normalizeConfigScalar(row.value);
    if (!validSiteText(value, name === 'record_No')) throw conflict();
    return { ...row, name, value, raw: row.value };
  });
  return { scope, rows, revision: sign(key, [type, actor.id, actor.authVersion, actor.expiresAt, scope, rows]) };
}

export function siteTextForm(container: Container, actor: AdminAuthorityActor, key: string, params: URLSearchParams) {
  if (params.size !== 1 || params.get('tab_id') !== '26') throw invalid();
  return adminReadSnapshot(container, async ({ db }) => {
    authorize(await loadAdminAuthorityReadActor(db, actor, grant));
    const { rows, revision } = await source(db, actor, key, false);
    await assertAdminLegacyProductReadDeadline(db, actor);
    return { title: page, status: true, method: 'POST', action, rules: [
      { type: 'hidden', field: 'tab_id', value: 26 },
      { type: 'hidden', field: 'request_id', value: crypto.randomUUID() },
      { type: 'hidden', field: 'revision', value: revision },
      ...rows.sort((a, b) => b.sort - a.sort || b.id - a.id).map(({ name, value }) => ({
        type: 'input', field: name, title: name === 'site_name' ? '站点名称' : '备案号', value,
        props: { maxlength: 100, required: name === 'site_name' },
      })),
    ] };
  });
}

export async function saveSiteText(container: Container, actor: AdminAuthorityActor, env: Env, body: unknown) {
  if (container.db instanceof PgTransaction) throw invalid();
  const { requestId, revision, values } = parseSiteTextSave(body);
  const path = '/' + action + '/request/' + requestId;
  const payload = sign(env.APP_KEY, [type, actor.id, requestId, revision, values]);
  const result = await withAdminAuthorityWriteTx(container, actor, grant, async (tx, live) => {
    authorize(live);
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('admin-commerce-settings'))`);
    await tx.execute(sql`LOCK TABLE ONLY public.system_config IN SHARE ROW EXCLUSIVE MODE NOWAIT`);
    const receipt = async () => {
      const rows = await tx.select().from(systemLog).where(and(eq(systemLog.adminId, actor.id),
        eq(systemLog.type, type), eq(systemLog.path, path))).limit(2);
      if (!rows.length) return;
      const [log] = rows;
      const match = /^v1:([a-f0-9]{64}):([a-f0-9]{64})$/u.exec(log.action);
      if (rows.length !== 1 || !match || match[1] !== payload || log.page !== page || log.method !== 'POST'
        || log.storeId || log.merchantId) throw conflict();
      return match[2];
    };
    const prior = await receipt();
    if (prior) {
      await assertAdminLegacyProductReadDeadline(tx, actor);
      return { revision: prior, replayed: true };
    }
    const before = await source(tx, actor, env.APP_KEY, true);
    if (before.revision !== revision) throw conflict();
    for (const row of before.rows) {
      if (row.value === values[row.name]) continue;
      const [changed] = await tx.update(config).set({ value: values[row.name] }).where(and(eq(config.id, row.id),
        eq(config.menuName, row.name), eq(config.isStore, 0), eq(config.configTabId, 26), eq(config.status, 1),
        sql`xmin::text = ${row.version}`)).returning({ id: config.id });
      if (!changed || changed.id !== row.id) throw conflict();
    }
    const after = await source(tx, actor, env.APP_KEY, true);
    if (before.scope.version !== after.scope.version || before.rows.some((row, i) => {
      const current = after.rows[i];
      const keep = row.value === values[row.name];
      return row.metadata !== current.metadata || current.raw !== (keep ? row.raw : values[row.name])
        || (keep && row.version !== current.version);
    })) throw conflict();
    await recordLegacyMutation(tx, { adminId: actor.id, path, page, type, method: 'POST', action: `v1:${payload}:${after.revision}` });
    if (await receipt() !== after.revision || (await source(tx, actor, env.APP_KEY, true)).revision !== after.revision) throw conflict();
    authorize(await loadAdminAuthorityLiveActor(tx, actor, grant));
    await assertAdminLegacyProductReadDeadline(tx, actor);
    return { revision: after.revision, replayed: false };
  });
  const cleared = await Promise.allSettled(textFields.map(async name => env.CONFIG_KV.delete('cfg_' + name)));
  return { ...result, request_id: requestId, committed: true,
    cache_status: cleared.every(result => result.status === 'fulfilled') ? 'cleared' : 'pending' };
}
