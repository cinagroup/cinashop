import { and, eq, ne, sql } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { systemConfig } from '@/models/schema';
import { erpAuthState, erpConnection, erpCredential } from '@/models/erp';
import { assertErpBindings, assertErpStateReady, erpConflict, erpCredentialAad, lockErpConfig,
  lockErpScope, readErpConfig, type ErpEnv } from '@/services/erp/ErpConnectionPolicy';
import { erpInteger, erpObject, erpText } from '@/services/erp/ErpInput';
import { erpCanonical, erpSha256 } from '@/services/erp/ErpProtocol';
import { ErpProviderClient } from '@/services/erp/ErpProviderPolicy';
import { ErpSecretCodec } from '@/services/erp/ErpSecretCodec';
import { normalizeConfigScalar } from '@/utils/config';
import { ApiErrorCode, AuthException, ServiceUnavailableException } from '@/utils/errors';
import { type AdminAuthorityActor, adminAuthorityWriteError, loadAdminAuthorityReadActor } from './AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { hasAdminPermission } from './AdminPermissionService';
import { adminReadSnapshot } from './AdminReadSnapshot';

const unavailable = () => new ServiceUnavailableException('ERP 门店目录暂不可用');
type Page = { page: number; limit: number };

async function enabled(db: DbClient) {
  const rows = await db.select({ name: systemConfig.menuName, value: systemConfig.value }).from(systemConfig)
    .where(and(eq(systemConfig.isStore, 0), sql`lower(btrim(${systemConfig.menuName}))='erp_open'`)).limit(2);
  if (!rows.length) return false;
  if (rows.length !== 1 || rows[0].name !== 'erp_open') throw unavailable();
  const flag = normalizeConfigScalar(rows[0].value);
  if (flag === '0') return false;
  if (flag !== '1') throw unavailable();
  return true;
}

// Store selection precedes binding. The caller must manage both domains and
// hold the directory grant. A callback capability cannot authorize this read.
async function admission(container: Container, env: ErpEnv, actor: AdminAuthorityActor) {
  return adminReadSnapshot(container, async ({ db }) => {
    const live = await loadAdminAuthorityReadActor(db, actor, 'erp_shop.view');
    if (live.divisionId !== 0 || (live.level !== 0 && (!hasAdminPermission(live.keys, 'store.manage')
      || !hasAdminPermission(live.keys, 'erp.connection.manage'))))
      throw new AuthException('无权查询平台 ERP 门店', ApiErrorCode.ERR_AUTH);
    if (!await enabled(db)) {
      await assertAdminLegacyProductReadDeadline(db, actor);
      return null;
    }
    await assertErpStateReady(db);
    await db.execute(sql`SET LOCAL lock_timeout='2s'`);
    await lockErpConfig(db);
    await lockErpScope(db);
    const config = await readErpConfig(db, env);
    // The ERP lifecycle permits one non-revoked connection per application.
    // Never pick the newest account or accept a caller-selected connection.
    const rows = await db.select().from(erpConnection).where(and(eq(erpConnection.appKey, config.appKey),
      eq(erpConnection.credentialFingerprint, config.fingerprint), ne(erpConnection.state, 'revoked'))).limit(2);
    const connection = rows[0];
    if (rows.length !== 1 || !['active', 'enrolled'].includes(connection.state) || connection.revokedAt !== null)
      throw unavailable();
    await assertErpBindings(db, connection, config);
    const [ticket] = await db.select({ version: erpCredential.version, sealed: erpCredential.accessTokenSealed,
      issued: erpCredential.issuedAt, expires: erpCredential.expiresAt, observation: erpCredential.shopObservationHash,
      authorization: erpCredential.authStateHash, modified: erpCredential.updatedAt })
      .from(erpCredential).innerJoin(erpAuthState, and(eq(erpAuthState.stateHash, erpCredential.authStateHash),
        eq(erpAuthState.connectionId, connection.id), eq(erpAuthState.appKey, config.appKey),
        eq(erpAuthState.credentialFingerprint, config.fingerprint), eq(erpAuthState.state, 'consumed')))
      .where(and(eq(erpCredential.connectionId, connection.id), eq(erpCredential.appKey, config.appKey),
        eq(erpCredential.credentialFingerprint, config.fingerprint), eq(erpCredential.state, 'usable'),
        sql`${erpCredential.issuedAt} <= extract(epoch FROM clock_timestamp())
          AND ${erpCredential.expiresAt} > extract(epoch FROM clock_timestamp())`));
    if (!ticket || ticket.observation !== connection.shopObservationHash) throw unavailable();
    const version = erpSha256(erpCanonical({ revision: config.revision, connection, ticket }));
    await assertAdminLegacyProductReadDeadline(db, actor);
    return { version, config, ticket, connection };
  }).catch(adminAuthorityWriteError);
}

function shopPage(data: Record<string, unknown>, limit: number, secrets: string[]) {
  // The legacy driver returns data.datas. The connection binding client
  // consumes data.shops. Never merge two different views of a page.
  if (('datas' in data) === ('shops' in data)) throw unavailable();
  const rows = 'datas' in data ? data.datas : data.shops;
  if (!Array.isArray(rows) || rows.length > limit || (data.has_next !== undefined && typeof data.has_next !== 'boolean')
    || (!rows.length && data.has_next)) throw unavailable();
  const seen = new Set<number>();
  return rows.map(item => {
    const row = erpObject(item), shop_id = erpInteger(row.shop_id, 'ERP 店铺');
    const shop_name = erpText(row.shop_name, 'ERP 店铺名称', 128).trim();
    if (seen.has(shop_id) || !shop_name || /[<>\u202a-\u202e\u2066-\u2069]/iu.test(shop_name)
      || secrets.some(secret => shop_name.includes(secret))) throw unavailable();
    seen.add(shop_id);
    return { shop_id, shop_name };
  });
}

export async function readErpShops(container: Container, env: ErpEnv, actor: AdminAuthorityActor, { page, limit }: Page) {
  const before = await admission(container, env, actor);
  if (!before) return [];
  const { connection, config, ticket } = before;
  // No transaction, connection/scope lock or admin lock spans the provider call.
  const accessToken = await new ErpSecretCodec(env).open(ticket.sealed, erpCredentialAad(connection, ticket.version, 'access'));
  let rows;
  try {
    const data = await new ErpProviderClient().query('shops', { appKey: config.appKey, appSecret: config.appSecret, accessToken },
      { page_index: page, page_size: limit }, Math.floor(Date.now() / 1000));
    rows = shopPage(data, limit, [config.appSecret, accessToken]);
  } catch { throw unavailable(); }
  const after = await admission(container, env, actor);
  if (!after || before.version !== after.version) throw erpConflict('ERP 门店授权已变化，请重新查询');
  return rows;
}
