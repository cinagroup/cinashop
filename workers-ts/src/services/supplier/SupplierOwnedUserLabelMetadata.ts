import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { withTx, type Container, type DbClient } from '@/lib/di';
import { legacyCategory, systemAdmin, systemMenus, systemRole, systemSupplier, userLabel } from '@/models/schema';
import { ApiErrorCode, AuthException, ServiceUnavailableException } from '@/utils/errors';
import { assertSupplierProductLabelAuthority, type SupplierProductLabelActor } from './SupplierProductLabelService';

export const SUPPLIER_OWNED_USER_LABEL_METADATA_PATH = '/supplierapi/product/getUserLabel';
const menuPaths = ['product/getUserLabel', SUPPLIER_OWNED_USER_LABEL_METADATA_PATH] as const;
const MAX_GROUPS = 1000;
const MAX_LABELS = 2000;
const MAX_RESPONSE_BYTES = 128 * 1024;
const MAX_INTEGER = 2_147_483_647;

export interface OwnedUserLabelCategoryRow {
  id: number; name: string; type: number; relationId: number; ownerId: number; group: number; sort: number;
}
export interface OwnedUserLabelRow {
  id: number; labelCate: number; name: string; relationId: number; tagId: string; type: number;
}
export interface OwnedUserLabelChild {
  id: number; label_cate: number; label_name: string; relation_id: number;
  tag_id: string; type: 2; label: string; value: number;
}
export interface OwnedUserLabelCategory {
  id: number; value: number; label_cate: 0; label_name: string; label: string;
  store_id: 0; type: 2; children?: OwnedUserLabelChild[];
}

const positiveId = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n > 0 && n <= MAX_INTEGER;
const signedInt = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= -2147483648 && n <= MAX_INTEGER;
const text = (value: unknown, limit: number): value is string => typeof value === 'string'
  && !value.includes('\u0000') && [...value].length <= limit;
const unavailable = () => new ServiceUnavailableException('供应商用户标签元数据不可用，请核实目录');
const denied = () => new AuthException('未授予供应商用户标签元数据读取权限', ApiErrorCode.ERR_AUTH);

/** This is not purchase-label authority. Require an explicitly assigned,
 * active, exact numeric API-menu grant even for the primary administrator.
 * The menu path and method are exact reviewed storage values: no generic
 * product grant, missing/default verb, wildcard or normalized variant qualifies.
 * One statement witnesses the live admin, supplier, role and menu together. */
export function ownedUserLabelMetadataGrantQuery(db: DbClient, supplierId: number, actorId: number) {
  const assignedRole = sql`exists (
    select 1 from pg_catalog.unnest(pg_catalog.string_to_array(${systemAdmin.roles}, ',')) as role_token(value)
    where pg_catalog.btrim(role_token.value) = ${systemRole.id}::text
  )`;
  const assignedMenu = sql`exists (
    select 1 from pg_catalog.unnest(pg_catalog.string_to_array(${systemRole.rules}, ',')) as menu_token(value)
    where pg_catalog.btrim(menu_token.value) = ${systemMenus.id}::text
  )`;
  return db.select({ menuId: systemMenus.id }).from(systemAdmin)
    .innerJoin(systemSupplier, and(eq(systemSupplier.id, systemAdmin.relationId),
      eq(systemSupplier.id, supplierId), eq(systemSupplier.isShow, 1), eq(systemSupplier.isDel, 0)))
    .innerJoin(systemRole, and(eq(systemRole.type, 4), eq(systemRole.relationId, supplierId),
      eq(systemRole.status, 1), sql`${systemRole.id} > 0`, assignedRole))
    .innerJoin(systemMenus, and(eq(systemMenus.type, 4), eq(systemMenus.authType, 2),
      eq(systemMenus.access, 1), eq(systemMenus.isDel, 0), sql`${systemMenus.id} > 0`,
      eq(systemMenus.methods, 'GET'), inArray(systemMenus.apiUrl, [...menuPaths]), assignedMenu))
    .where(and(eq(systemAdmin.id, actorId), eq(systemAdmin.adminType, 4),
      eq(systemAdmin.relationId, supplierId), eq(systemAdmin.status, 1), eq(systemAdmin.isDel, 0),
      sql`pg_catalog.cardinality(pg_catalog.string_to_array(${systemAdmin.roles}, ',')) <= 512`,
      sql`pg_catalog.cardinality(pg_catalog.string_to_array(${systemRole.rules}, ',')) <= 512`))
    .limit(1);
}

export async function assertOwnedUserLabelMetadataOptIn(db: DbClient, supplierId: number, actorId: number) {
  if (!positiveId(supplierId) || !positiveId(actorId)) throw denied();
  const rows = await ownedUserLabelMetadataGrantQuery(db, supplierId, actorId);
  if (rows.length !== 1 || !positiveId(rows[0]?.menuId)) throw denied();
}

export function ownedUserLabelCategoryQuery(db: DbClient, supplierId: number) {
  return db.select({ id: legacyCategory.id, name: legacyCategory.name, type: legacyCategory.type,
    relationId: legacyCategory.relationId, ownerId: legacyCategory.ownerId, group: legacyCategory.group,
    sort: legacyCategory.sort }).from(legacyCategory)
    .where(and(eq(legacyCategory.type, 2), eq(legacyCategory.relationId, supplierId),
      eq(legacyCategory.ownerId, 0), eq(legacyCategory.group, 0)))
    .orderBy(desc(legacyCategory.sort), desc(legacyCategory.id)).limit(MAX_GROUPS + 1);
}

export function ownedUserLabelQuery(db: DbClient, supplierId: number) {
  return db.select({ id: userLabel.id, labelCate: userLabel.labelCate, name: userLabel.name,
    relationId: userLabel.relationId, tagId: userLabel.tagId, type: userLabel.type }).from(userLabel)
    .where(and(eq(userLabel.type, 2), eq(userLabel.relationId, supplierId)))
    .orderBy(asc(userLabel.id)).limit(MAX_LABELS + 1);
}

/** Read-only metadata DTO. No user/relation/product binding is consulted,
 * no target-only fields are emitted and no unknown or foreign row is trusted. */
export function projectOwnedUserLabelMetadata(supplierId: number,
  categories: readonly OwnedUserLabelCategoryRow[], labels: readonly OwnedUserLabelRow[]): OwnedUserLabelCategory[] {
  if (!positiveId(supplierId) || categories.length > MAX_GROUPS || labels.length > MAX_LABELS) throw unavailable();
  const categoryIds = new Set<number>(), labelIds = new Set<number>();
  for (const row of categories) {
    if (!positiveId(row.id) || categoryIds.has(row.id) || row.type !== 2 || row.relationId !== supplierId
      || row.ownerId !== 0 || row.group !== 0 || !signedInt(row.sort) || !text(row.name, 255)) throw unavailable();
    categoryIds.add(row.id);
  }
  const byCategory = new Map<number, OwnedUserLabelChild[]>();
  // The historical child query has no explicit sort; deterministic ID order is
  // an implementation choice, not an asserted historical database order.
  for (const row of [...labels].sort((a, b) => a.id - b.id)) {
    if (!positiveId(row.id) || labelIds.has(row.id) || !signedInt(row.labelCate) || row.labelCate < 0
      || row.type !== 2 || row.relationId !== supplierId || !text(row.name, 255) || !text(row.tagId, 64)) throw unavailable();
    labelIds.add(row.id);
    const child: OwnedUserLabelChild = { id: row.id, label_cate: row.labelCate, label_name: row.name,
      relation_id: supplierId, tag_id: row.tagId, type: 2, label: row.name, value: row.id };
    const list = byCategory.get(row.labelCate) ?? [];
    list.push(child); byCategory.set(row.labelCate, list);
  }
  let remaining = labels.length;
  const result = [...categories].sort((a,b) => b.sort-a.sort || b.id-a.id).map(row => {
    const item: OwnedUserLabelCategory = { id: row.id, value: row.id, label_cate: 0,
      label_name: row.name, label: row.name, store_id: 0, type: 2 };
    const children = byCategory.get(row.id);
    if (children?.length) { item.children = children; remaining -= children.length; }
    else if (remaining === 0) item.children = [];
    return item;
  });
  if (new TextEncoder().encode(JSON.stringify({ status: 200, msg: 'ok', data: result })).length > MAX_RESPONSE_BYTES) throw unavailable();
  return result;
}

/** A trusted internal port for the read-only sequence; production supplies only
 * the transaction-bound implementation below, never request-selected ports. */
export interface OwnedUserLabelMetadataReadPort {
  authorize(): Promise<void>;
  categories(): Promise<readonly OwnedUserLabelCategoryRow[]>;
  labels(): Promise<readonly OwnedUserLabelRow[]>;
}
export async function readOwnedUserLabelMetadataFromPort(supplierId: number, port: OwnedUserLabelMetadataReadPort) {
  if (!positiveId(supplierId)) throw denied();
  await port.authorize();
  const categories = await port.categories();
  if (categories.length > MAX_GROUPS) throw unavailable();
  const labels = await port.labels();
  await port.authorize();
  return projectOwnedUserLabelMetadata(supplierId, categories, labels);
}

export async function readSupplierOwnedUserLabelMetadata(container: Container, supplierId: number, actor: SupplierProductLabelActor) {
  if (!positiveId(supplierId) || !actor || !positiveId(actor.id)) throw denied();
  return withTx(container, async db => {
    await db.execute(sql`SET TRANSACTION ISOLATION LEVEL READ COMMITTED, READ ONLY`);
    await db.execute(sql`SET LOCAL statement_timeout='5s'`);
    await db.execute(sql`SET LOCAL lock_timeout='2s'`);
    await db.execute(sql`SET LOCAL idle_in_transaction_session_timeout='5s'`);
    return readOwnedUserLabelMetadataFromPort(supplierId, {
      async authorize() {
        // Preserve the existing live actor and product-view authority, then
        // separately witness the exact role/menu grant; neither alone suffices.
        await assertSupplierProductLabelAuthority(db, supplierId, actor, 'GET', SUPPLIER_OWNED_USER_LABEL_METADATA_PATH);
        await assertOwnedUserLabelMetadataOptIn(db, supplierId, actor.id);
      },
      async categories() { return await ownedUserLabelCategoryQuery(db, supplierId); },
      async labels() { return await ownedUserLabelQuery(db, supplierId); },
    });
  });
}
