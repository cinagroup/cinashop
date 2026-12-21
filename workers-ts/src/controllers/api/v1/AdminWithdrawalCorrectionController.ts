import { eq, and, sql } from 'drizzle-orm';
import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import type { DbClient } from '@/lib/di';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { systemLog, userExtract } from '@/models/schema';
import { adminAuthorityWriteError, loadAdminAuthorityLiveActor, loadAdminAuthorityReadActor,
  withAdminAuthorityWriteTx, type AdminAuthorityLiveActor } from '@/services/admin/AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from '@/services/admin/AdminLegacyProductReadAuthority';
import { recordLegacyMutation } from '@/services/admin/AdminLegacyMutationLog';
import { adminReadSnapshot } from '@/services/admin/AdminReadSnapshot';
import { correctionDigest, correctionSnapshot, currentDetails, invalidCorrection, openCorrection,
  staleCorrection } from '@/services/user/WithdrawalCorrection';
import { ApiErrorCode, AuthException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

const grant = 'extract_correction.manage', type = 'extract_correction';
function allow(live: AdminAuthorityLiveActor) {
  if (live.divisionId || (live.level !== 0 && (live.legacyRuleIds.length ||
      !live.keys.has(grant) || !live.keys.has('extract.manage'))))
    throw new AuthException('无权更正收款资料', ApiErrorCode.ERR_AUTH);
}

function context(c: Context<AppHonoEnv>) {
  const request = c.req.raw, h = request.headers, raw = c.req.param('id');
  c.header('Referrer-Policy', 'no-referrer');
  if (!raw || !/^[1-9]\d{0,9}$/u.test(raw) || Number(raw) > 2147483647 || /[?#]/u.test(request.url) ||
      (h.has('origin') && h.get('origin') !== new URL(request.url).origin) ||
      (h.get('sec-fetch-site') ?? 'same-origin') !== 'same-origin' || (h.get('sec-fetch-dest') ?? 'empty') !== 'empty' ||
      ['x-admin-id','x-tenant-id','x-division-id','x-user-id','x-store-id','x-merchant-id','x-supplier-id',
        'x-method-override','x-http-method-override','x-original-method','x-http-method','purpose','sec-purpose',
        'x-purpose','x-moz','range','if-none-match','if-modified-since'].some(k => h.has(k))) throw invalidCorrection();
  const actor = { id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0 };
  const container = c.get('container'), key = c.env.APP_KEY, id = Number(raw);
  const read = <T>(fn: (db: DbClient) => Promise<T>) => adminReadSnapshot(container, async ({ db }) => {
    allow(await loadAdminAuthorityReadActor(db, actor, grant));
    const result = await fn(db);
    await assertAdminLegacyProductReadDeadline(db, actor);
    return result;
  }).catch(adminAuthorityWriteError);
  const sign = (...fields: unknown[]) => correctionDigest(key, 'reviewer', actor.id, actor.authVersion, actor.expiresAt, id, ...fields);
  return { actor, container, key, id, read, sign };
}

export async function form(c: Context<AppHonoEnv>) {
  const { key, id, read, sign } = context(c);
  return jsonOk(c, await read(async db => {
    const { row, revision } = await correctionSnapshot(db, key, id, false);
    return { id, action: 'finance/extract/' + id, method: 'PUT', extract_type: row.extractType, net: row.extractPrice,
      current: { ...currentDetails(row), qrcode_url: '' }, revision: sign('form', revision) };
  }));
}

export async function update(c: Context<AppHonoEnv>) {
  const { key, actor, container, id, read, sign } = context(c);
  const headers = c.req.raw.headers, request = headers.get('idempotency-key'), mode = headers.get('x-admin-confirmed');
  if (!request || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(request) ||
      (mode !== 'extract-correction-preview' && mode !== 'extract-correction-save')) throw invalidCorrection();
  const body = await legacyWriteBody(c.req.raw, 4096), { confirmation, revision, approval } = body;
  const preview = mode === 'extract-correction-preview';
  if (Object.keys(body).length !== (preview ? 2 : 3) || typeof revision !== 'string' || !/^[a-f0-9]{64}$/u.test(revision) ||
      typeof confirmation !== 'string' || !/^[a-zA-Z0-9_-]{40,3500}$/u.test(confirmation)) throw invalidCorrection();
  const command = sign('commit', request, revision, confirmation);
  const prepare = async (db: DbClient, lock: boolean) => {
    const source = await correctionSnapshot(db, key, id, lock);
    if (revision !== sign('form', source.revision)) throw staleCorrection();
    const next = await openCorrection(db, key, source, confirmation, lock);
    return { source, next, proof: sign('preview', command, next) };
  };
  if (preview) return jsonOk(c, await read(async db => {
    const { next, proof } = await prepare(db, false);
    return { id, request_id: request, proposed: next.details, approval: proof, expires: next.expires };
  }));
  if (typeof approval !== 'string' || !/^[a-f0-9]{64}$/u.test(approval)) throw invalidCorrection();
  const path = '/withdrawal/correction/' + request, receipt = sign('receipt', command, approval);
  const result = await withAdminAuthorityWriteTx(container, actor, grant, async (db, live) => {
    allow(live);
    await db.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${path}, 0))`);
    const logs = await db.select().from(systemLog).where(and(eq(systemLog.type, type), eq(systemLog.path, path))).limit(2);
    if (logs.length) {
      const current = await correctionSnapshot(db, key, id, true);
      if (logs.length !== 1 || logs[0].adminId !== actor.id || logs[0].method !== 'PUT' ||
          logs[0].action !== id + ':' + receipt + ':' + sign('saved', current.revision)) throw staleCorrection();
      return { replayed: true };
    }
    const { source, next, proof } = await prepare(db, true);
    if (approval !== proof) throw staleCorrection();
    const d = next.details, channel = source.row.extractType;
    const changed = { realName: d.real_name, extractNumber: d.extract_number, bankName: d.bank_name,
      bankAddress: d.bank_address, bankCode: channel === 'bank' ? d.extract_number : '',
      alipayCode: channel === 'alipay' ? d.extract_number : '', wechat: channel === 'weixin' ? d.extract_number : '',
      qrcodeUrl: d.qrcode_url };
    const expected = { ...source.row, ...changed };
    const saved = await db.update(userExtract).set(changed)
      .where(and(eq(userExtract.id, id), eq(userExtract.uid, source.row.uid), eq(userExtract.status, 0))).returning({ id: userExtract.id });
    if (saved.length !== 1 || saved[0].id !== id) throw staleCorrection();
    const verify = async () => {
      const current = await correctionSnapshot(db, key, id, true);
      if (JSON.stringify(current.row) !== JSON.stringify(expected) || current.context !== source.context ||
          next.expires <= Math.floor(Date.now() / 1000)) throw staleCorrection();
      await openCorrection(db, key, source, confirmation, true);
      return current.revision;
    };
    const savedRevision = await verify();
    await recordLegacyMutation(db, { adminId: actor.id, type, path, method: 'PUT', page: '提现收款资料更正',
      action: id + ':' + receipt + ':' + sign('saved', savedRevision) });
    if (await verify() !== savedRevision) throw staleCorrection();
    allow(await loadAdminAuthorityLiveActor(db, actor, grant));
    await assertAdminLegacyProductReadDeadline(db, actor);
    return { replayed: false };
  });
  return jsonOk(c, { id, request_id: request, committed: true, ...result }, '收款资料已更正，提现仍待审核');
}
