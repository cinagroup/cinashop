import { createHash, createHmac } from 'node:crypto';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { outAccount as account, outInterface as catalog, systemLog } from '@/models/schema';
import { issueOutCredential, normalizeOutRoute, outRuntimeStatus } from '@/services/out/OutApiService';
import { ApiErrorCode, AuthException, HttpApiException, NotFoundException, ValidateException } from '@/utils/errors';
import { loadAdminAuthorityLiveActor, loadAdminAuthorityReadActor, withAdminAuthorityWriteTx,
  type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { hasAdminPermission } from './AdminPermissionService';
import { adminReadSnapshot } from './AdminReadSnapshot';

const grant = 'external_account.manage', type = 'legacy_out_account';
const invalid = () => new ValidateException('对外账号参数或操作确认无效');
const conflict = () => new HttpApiException('账号、授权目录或请求已变化，请重新核对', 409, 409);
const sha = (value: string) => createHash('sha256').update(value).digest('hex');
export type OutOperation = 'create' | 'update' | 'status' | 'delete';
const methods = { create: 'POST', update: 'POST', status: 'PUT', delete: 'DELETE' };

function allowed(live: AdminAuthorityLiveActor) {
  return live.divisionId === 0 && (live.level === 0 || (hasAdminPermission(live.keys, grant)
    && hasAdminPermission(live.keys, 'external_api.manage')));
}
function check(live: AdminAuthorityLiveActor) {
  if (!allowed(live)) throw new AuthException('无权管理平台对外账号', ApiErrorCode.ERR_AUTH);
}

function ids(value: unknown) {
  if (!Array.isArray(value) || value.length > 512 || new Set(value).size !== value.length
    || value.some(id => !Number.isInteger(id) || id < 1 || id > 2147483647)) throw invalid();
  return [...value as number[]].sort((a, b) => a - b);
}

function parse(operation: OutOperation, id: number, target: number, version: string | null, body: Record<string, unknown>) {
  if ((operation === 'create' ? id !== 0 : !Number.isInteger(id) || id < 1 || id > 2147483647)
    || (operation === 'status' ? target !== 1 && target !== 2 : target !== 0)) throw invalid();
  const form = operation === 'create' || operation === 'update';
  const fields = ['request_id', ...form ? ['appid', 'title', 'status', 'rules', 'rotate_secret']
    : operation === 'status' ? ['rotate_secret'] : []];
  const { request_id: uuid, rotate_secret: rotate } = body;
  if (Object.keys(body).length !== fields.length || !fields.every(key => Object.hasOwn(body, key))
    || typeof uuid !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(uuid)
    || (operation === 'create' ? version !== null : !version || !/^"[a-f0-9]{64}"$/u.test(version))
    || (operation !== 'delete' && typeof rotate !== 'boolean')) throw invalid();
  const common = { operation, id, target, uuid, version, issue: operation === 'create' || rotate === true };
  if (!form) {
    if (operation === 'status' && rotate !== (target === 1)) throw invalid();
    return { ...common, form: null };
  }
  const { appid, title, status } = body;
  if (typeof appid !== 'string' || !/^[A-Za-z0-9._:-]{3,50}$/u.test(appid)
    || typeof title !== 'string' || title.trim() !== title || title.length > 200
    || /[\p{Cc}\p{Cf}\p{Cs}<>@\\]|:\/\/|password|token|secret|bearer|authorization|密钥|口令|密码|[a-z0-9_-]{32}/iu.test(title)
    || (status !== 1 && status !== 2) || (operation === 'create' && rotate !== false)) throw invalid();
  return { ...common, form: { appid, title, status, rules: ids(body.rules) } };
}

// The database computes the fingerprints. No verifier, plaintext duplicate,
// login address, or push credential crosses the administrative read boundary.
async function state(db: DbClient, id: number, lock = false) {
  const query = db.select({
    id: account.id, appid: account.appid, title: account.title, status: account.status, deleted: account.isDel,
    rules: sql<string | null>`case when octet_length(${account.rules}) <= 65536 then ${account.rules} end`,
    fresh: sql<boolean>`${account.lastTime}=0 AND ${account.ip}='' AND ${account.pushOpen}=0 AND ${account.pushAccount}=''
      AND ${account.pushPassword}='' AND ${account.pushTokenUrl}='' AND ${account.userUpdatePush}=''
      AND ${account.orderCreatePush}='' AND ${account.orderPayPush}='' AND ${account.refundCreatePush}=''
      AND ${account.refundCancelPush}=''`,
    empty: sql<boolean>`${account.apppwd} = ''`,
    verifier: sql<string>`encode(sha256(convert_to(${account.appsecret}, 'UTF8')), 'hex')`,
    fixed: sql<string>`encode(sha256(convert_to((to_jsonb(${account}) - 'appsecret' - 'apppwd' - 'title'
      - 'rules' - 'status' - 'is_del')::text, 'UTF8')), 'hex')`,
    fingerprint: sql<string>`encode(sha256(convert_to(to_jsonb(${account})::text, 'UTF8')), 'hex')`,
    rowVersion: sql<string>`xmin::text`,
  }).from(account).where(eq(account.id, id));
  const [row] = await (lock ? query.for('update', { noWait: true }) : query);
  if (!row) throw new NotFoundException('对外账号不存在');
  return row;
}
type State = Awaited<ReturnType<typeof state>>;
function tag(row: State, actor: AdminAuthorityActor, key: string) {
  return '"' + createHmac('sha256', key).update(JSON.stringify(['admin.out-account.v1', actor.id, actor.authVersion,
    actor.expiresAt, row.id, row.rowVersion, row.fingerprint])).digest('hex') + '"';
}
export async function accountEditTag(db: DbClient, id: number, actor: AdminAuthorityActor, live: AdminAuthorityLiveActor, key: string) {
  return allowed(live) ? tag(await state(db, id), actor, key) : undefined;
}

async function verifyCatalog(db: DbClient, rules: number[]) {
  if (!rules.length) return '';
  const rows = await db.select({ id: catalog.id, method: catalog.method, url: catalog.url, revision: sql<string>`xmin::text` })
    .from(catalog).where(and(inArray(catalog.id, rules), eq(catalog.type, 1), eq(catalog.isDel, 0))).orderBy(catalog.id);
  if (rows.length !== rules.length || rows.some(row => !/^(?:GET|PUT|POST|DELETE)$/iu.test(row.method)
    || /\s|\/\/|[?#\\]/u.test(row.url) || outRuntimeStatus(row.method, row.url) === 'not_migrated')
    || new Set(rows.map(row => normalizeOutRoute(row.method, row.url))).size !== rows.length)
    throw new ValidateException('仅可授予已接入、有效且不重复的接口');
  return sha(JSON.stringify(rows));
}

function existingRules(raw: string | null) {
  if (raw === null) throw conflict();
  try { return ids(JSON.parse(raw)); } catch { throw conflict(); }
}

export async function saveOutAccount(container: Container, actor: AdminAuthorityActor, key: string, operation: OutOperation,
  id: number, target: number, version: string | null, body: Record<string, unknown>) {
  const input = parse(operation, id, target, version, body);
  const path = '/setting/system_out/request/' + input.uuid, method = methods[operation];
  const payload = sha(JSON.stringify(input));
  async function receipt(tx: DbClient) {
    const entries = await tx.select({ action: systemLog.action, method: systemLog.method }).from(systemLog)
      .where(and(eq(systemLog.adminId, actor.id), eq(systemLog.type, type), eq(systemLog.path, path))).limit(2);
    if (!entries.length) return null;
    const match = /^v1;(create|update|status|delete);([1-9]\d{0,9});([12]);([a-f0-9]{64});([a-f0-9]{64})$/u.exec(entries[0].action);
    if (entries.length !== 1 || entries[0].method !== method || !match || match[1] !== operation || match[4] !== payload
      || Number(match[2]) > 2147483647 || (id && Number(match[2]) !== id)) throw conflict();
    return { id: Number(match[2]), status: Number(match[3]), digest: match[5] };
  }

  // Never hold the authority barrier while computing a password hash.
  const prepare = input.issue && await adminReadSnapshot(container, async ({ db }) => {
    check(await loadAdminAuthorityReadActor(db, actor, grant));
    if (await receipt(db)) return false;
    if (id && tag(await state(db, id), actor, key) !== version) throw conflict();
    if (input.form) await verifyCatalog(db, input.form.rules);
    return true;
  });
  const issued = prepare ? await issueOutCredential() : null;
  return withAdminAuthorityWriteTx(container, actor, grant, async (tx, live) => {
    check(live);
    const prior = await receipt(tx);
    if (prior) {
      await assertAdminLegacyProductReadDeadline(tx, actor);
      return { id: prior.id, status: prior.status, replayed: true, secret_display: input.issue ? 'already_issued' : 'unchanged' };
    }
    if (input.issue && !issued) throw conflict();
    const form = input.form;
    // Share the modern editor's case-insensitive AppID lock before taking a row lock.
    if (form) await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${'out_account:' + form.appid.toLowerCase()}))`);
    const before = id ? await state(tx, id, true) : null;
    if (before && (before.deleted !== 0 || tag(before, actor, key) !== version)) throw conflict();
    if (form) {
      if (before && (form.appid !== before.appid || form.status !== before.status)) throw conflict();
      const duplicate = await tx.select({ id: account.id }).from(account).where(and(eq(account.isDel, 0),
        sql`lower(${account.appid})=lower(${form.appid})`, sql`${account.id} <> ${id}`)).limit(1);
      if (duplicate.length) throw conflict();
      if (before && !issued && JSON.stringify(existingRules(before.rules)) !== JSON.stringify(form.rules))
        throw new ValidateException('变更授权时必须轮换密钥');
    }
    const remove = operation === 'delete';
    if (remove && before?.status !== 2) throw new ValidateException('请先停用账号再删除');
    if (operation === 'status' && before?.status !== (target === 1 ? 2 : 1)) throw conflict();
    const rules = form?.rules ?? (target === 1 && before ? existingRules(before.rules) : undefined);
    const catalogBefore = rules ? await verifyCatalog(tx, rules) : null;
    const status = form?.status ?? (remove ? 2 : target);
    const changes = { status, apppwd: '', ...(issued ? { appsecret: issued.verifier } : {}),
      ...(form ? { title: form.title, rules: JSON.stringify(form.rules) } : {}), ...(remove ? { isDel: 1 } : {}) };
    const [written] = before
      ? await tx.update(account).set(changes).where(and(eq(account.id, id), eq(account.isDel, 0))).returning({ id: account.id })
      : await tx.insert(account).values({ ...changes, appid: form!.appid, addTime: Math.floor(Date.now() / 1000) }).returning({ id: account.id });
    if (!written || written.id < 1 || (before && written.id !== id)) throw conflict();
    const after = await state(tx, written.id);
    if (!after.empty || after.status !== status || after.deleted !== (remove ? 1 : 0)
      || after.appid !== (form?.appid ?? before?.appid) || after.title !== (form?.title ?? before?.title)
      || after.rules !== (form ? JSON.stringify(form.rules) : before?.rules)
      || after.verifier !== (issued ? sha(issued.verifier) : before?.verifier)
      || (before ? after.fixed !== before.fixed : !after.fresh)) throw conflict();
    const digest = createHmac('sha256', key).update(after.fingerprint).digest('hex');
    const action = ['v1', operation, after.id, status, payload, digest].join(';');
    await recordLegacyMutation(tx, { adminId: actor.id, path, method, type, action, page: '平台对外账号管理' });
    if ((await receipt(tx))?.digest !== digest || (await state(tx, written.id)).fingerprint !== after.fingerprint
      || (rules && await verifyCatalog(tx, rules) !== catalogBefore)) throw conflict();
    check(await loadAdminAuthorityLiveActor(tx, actor, grant));
    await assertAdminLegacyProductReadDeadline(tx, actor);
    return { id: after.id, status, replayed: false, ...(issued ? { issued_secret: issued.secret } : {}),
      secret_display: issued ? 'once' : 'unchanged' };
  });
}
