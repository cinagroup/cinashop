import { createHmac, timingSafeEqual } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { systemAttachment, systemLog, systemStorage as storage } from '@/models/schema';
import { ApiErrorCode, AuthException, HttpApiException, ServiceUnavailableException, ValidateException } from '@/utils/errors';
import { adminAuthorityWriteError, loadAdminAuthorityLiveActor, loadAdminAuthorityReadActor, withAdminAuthorityWriteTx,
  type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { hasAdminPermission } from './AdminPermissionService';
import { adminReadSnapshot } from './AdminReadSnapshot';
import { storageWriteError, validHost } from './AdminStorageHistory';

const grant = 'storage_create.manage', journal = 'storage_create', page = '登记历史云存储空间';
const invalid = () => new ValidateException('请核对空间名称、地域、访问范围和历史域名');
const conflict = () => new HttpApiException('历史空间清单、引用或登记凭据已变化，请核对原记录', 409, 409);

function authorize(live: AdminAuthorityLiveActor, provider: number) {
  if (![2, 3, 4].includes(provider)) throw invalid();
  if (live.divisionId !== 0 || live.level !== 0 && (!live.keys.has(grant) || !hasAdminPermission(live.keys, 'attachment.manage')))
    throw new AuthException('无权登记历史云存储空间', ApiErrorCode.ERR_AUTH);
}
function sign(key: string, actor: AdminAuthorityActor, provider: number, purpose: string, body: unknown) {
  return createHmac('sha256', key).update(JSON.stringify(['storage.create.v1', actor.id, actor.authVersion,
    actor.expiresAt, provider, purpose, body])).digest('hex');
}
function input(body: Record<string, unknown>) {
  const { name, region, acl, domain, cname, is_ssl, revision, request_id, expires_at } = body;
  if (Object.keys(body).length !== 9 || typeof name !== 'string' || !/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/u.test(name)
    || typeof region !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,62}$/u.test(region)
    || (acl !== 'private' && acl !== 'public-read') || (is_ssl !== 0 && is_ssl !== 1)
    || typeof domain !== 'string' || !validHost(domain) || typeof cname !== 'string'
    || (cname !== '' && (!validHost(cname) || cname === domain))
    || typeof revision !== 'string' || !/^[a-f0-9]{64}$/u.test(revision)
    || typeof request_id !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(request_id)
    || typeof expires_at !== 'number' || !Number.isSafeInteger(expires_at) || expires_at < 1) throw invalid();
  return { name, region, acl, domain, cname, is_ssl, revision, request_id, expires_at };
}

async function guard(db: DbClient) {
  const [row] = await db.execute(sql`SELECT count(*)=3 AS ready FROM pg_catalog.pg_class
    WHERE relnamespace='public'::regnamespace AND relname IN ('system_storage','system_attachment','system_log')
      AND relkind='r' AND relpersistence='p' AND NOT relrowsecurity AND NOT relforcerowsecurity
      AND NOT relhassubclass AND has_table_privilege(oid,'SELECT') AND to_regclass(quote_ident(relname))=oid`);
  if (row?.ready !== true) throw new ServiceUnavailableException('历史空间清单无法完整核对');
}

// Domain collisions span providers. Keep the signed version bounded and leave
// imported credentials in SQL. xmin also detects a change followed by a revert.
async function catalog(db: DbClient, provider: number, exclude?: number) {
  const [used] = await db.select({ id: systemAttachment.attId }).from(systemAttachment)
    .where(eq(systemAttachment.imageType, provider)).limit(1);
  if (used) throw conflict();
  const [row] = await db.execute(sql`SELECT count(*)::int AS total,
    encode(sha256(convert_to(coalesce(string_agg(fingerprint,'' ORDER BY id),''),'UTF8')),'hex') AS digest
    FROM (SELECT id, encode(sha256(convert_to(jsonb_build_array(xmin::text,to_jsonb(s))::text,'UTF8')),'hex') AS fingerprint
      FROM ONLY public.system_storage s ${exclude === undefined ? sql`` : sql`WHERE id<>${exclude}`}
      ORDER BY id LIMIT 10000) entries`);
  if (!row || Number(row.total) >= 10000 || typeof row.digest !== 'string')
    throw new ServiceUnavailableException('历史空间清单超出可审核范围');
  return row.digest;
}

export function storageCreationForm(container: Container, actor: AdminAuthorityActor, key: string, provider: number) {
  return adminReadSnapshot(container, async ({ db }) => {
    authorize(await loadAdminAuthorityReadActor(db, actor, grant), provider);
    await guard(db);
    const version = await catalog(db, provider);
    const request_id = crypto.randomUUID(), expires_at = Math.min(actor.expiresAt, Math.floor(Date.now()/1000) + 600);
    const revision = sign(key, actor, provider, 'form', [request_id, expires_at, version]);
    await assertAdminLegacyProductReadDeadline(db, actor);
    return { title: page, method: 'POST', action: 'setting/config/storage/' + provider, type: provider,
      runtime_authority: false, status: true, rules: [
        { type: 'input', field: 'name', title: '空间名称', value: '', props: { maxlength: 63 } },
        { type: 'input', field: 'region', title: '地域', value: '', props: { maxlength: 63 } },
        { type: 'select', field: 'acl', title: '原访问权限', value: 'private',
          options: [{ label: '私有', value: 'private' }, { label: '公共读', value: 'public-read' }] },
        { type: 'input', field: 'domain', title: '空间域名', value: '', props: { maxlength: 100 } },
        { type: 'input', field: 'cname', title: 'CNAME（可选）', value: '', props: { maxlength: 100 } },
        { type: 'radio', field: 'is_ssl', title: '原协议', value: 1,
          options: [{ label: 'HTTPS', value: 1 }, { label: 'HTTP', value: 0 }] },
        { type: 'hidden', field: 'request_id', value: request_id },
        { type: 'hidden', field: 'expires_at', value: expires_at },
        { type: 'hidden', field: 'revision', value: revision },
      ] };
  }).catch(adminAuthorityWriteError);
}

async function unique(db: DbClient, provider: number, values: ReturnType<typeof input>, except?: number) {
  const hosts = values.cname ? [values.domain, values.cname] : [values.domain];
  const [match] = await db.execute(sql`SELECT id FROM ONLY public.system_storage WHERE
    (type=${provider} AND lower(btrim(name))=${values.name}
      OR lower(btrim(domain)) IN ${hosts} OR lower(btrim(cname)) IN ${hosts})
    ${except === undefined ? sql`` : sql`AND id<>${except}`} LIMIT 1`);
  if (match) throw conflict();
}

export async function createStorageRecord(container: Container, actor: AdminAuthorityActor, key: string, provider: number,
  raw: Record<string, unknown>) {
  const values = input(raw);
  const { name, region, acl, domain, cname, is_ssl, request_id, expires_at, revision } = values;
  const path = '/setting/config/storage/create/' + request_id;
  return withAdminAuthorityWriteTx(container, actor, grant, async (db, live) => {
    authorize(live, provider);
    await guard(db);
    const logs = () => db.select().from(systemLog).where(and(eq(systemLog.adminId, actor.id),
      eq(systemLog.type, journal), eq(systemLog.path, path))).limit(2);
    const prior = await logs();
    const replayed = prior.length !== 0;
    let id: number, before: string | undefined, created: number | undefined;
    if (replayed) {
      const match = /^([1-9]\d{0,9}):[a-f0-9]{64}$/u.exec(prior[0].action);
      if (!match || Number(match[1]) > 2147483647) throw conflict();
      id = Number(match[1]);
    } else {
      await db.execute(sql`LOCK TABLE ONLY public.system_storage IN SHARE ROW EXCLUSIVE MODE NOWAIT`);
      await db.execute(sql`LOCK TABLE ONLY public.system_attachment IN SHARE MODE NOWAIT`);
      before = await catalog(db, provider);
      const expected = sign(key, actor, provider, 'form', [request_id, expires_at, before]);
      if (!timingSafeEqual(Buffer.from(expected), Buffer.from(revision))) throw conflict();
      await unique(db, provider, values);
      created = Math.floor(Date.now()/1000);
      if (created >= expires_at) throw conflict();
      const rows = await db.insert(storage).values({ name, type: provider, region, acl, domain, cname, isSsl: is_ssl,
        accessKey: '', status: 0, isDelete: 0, addTime: created, updateTime: created }).returning({ id: storage.id });
      if (rows.length !== 1 || rows[0].id < 1) throw conflict();
      id = rows[0].id;
    }
    async function receipt() {
      const [row] = await db.select({ added: storage.addTime, version: sql<string>`xmin::text` }).from(storage).where(and(
        eq(storage.id, id), eq(storage.type, provider), eq(storage.name, name), eq(storage.region, region),
        eq(storage.acl, acl), eq(storage.domain, domain), eq(storage.cname, cname), eq(storage.isSsl, is_ssl),
        eq(storage.status, 0), eq(storage.isDelete, 0), eq(storage.accessKey, ''), eq(storage.addTime, storage.updateTime)))
        .for('share', { noWait: true });
      if (!row || created !== undefined && row.added !== created) throw conflict();
      return id + ':' + sign(key, actor, provider, 'result', [values, id, row.added, row.version]);
    }
    if (!replayed) await recordLegacyMutation(db, {
      adminId: actor.id, method: 'POST', type: journal, page, path, action: await receipt(),
    });
    const entries = await logs(), log = entries[0];
    if (entries.length !== 1 || log.method !== 'POST' || log.page !== page || log.ip || log.adminName || log.storeId || log.merchantId
      || log.action !== await receipt()) throw conflict();
    if (!replayed) {
      if (before !== await catalog(db, provider, id)) throw conflict();
      await unique(db, provider, values, id);
    }
    authorize(await loadAdminAuthorityLiveActor(db, actor, grant), provider);
    await assertAdminLegacyProductReadDeadline(db, actor);
    return { id, type: provider, status: 0, runtime_authority: false, request_id, replayed };
  }).catch(storageWriteError);
}
