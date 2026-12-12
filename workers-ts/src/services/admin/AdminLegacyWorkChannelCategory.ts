import { and, asc, eq, inArray, isNull, ne, sql } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { legacyCategory as category, systemLog, workChannelCode as code } from '@/models/schema';
import { ApiErrorCode, AuthException, HttpApiException, NotFoundException, ValidateException } from '@/utils/errors';
import { adminAuthorityWriteError, loadAdminAuthorityLiveActor, loadAdminAuthorityReadActor, withAdminAuthorityWriteTx,
  type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { hasAdminPermission } from './AdminPermissionService';
import { adminReadSnapshot } from './AdminReadSnapshot';

type Body = Record<string, unknown>;
type Operation = 'add' | 'edit' | 'remove' | 'move';
const root = 'work/channel/cate';
const movePath = 'work/channel/code/bactch/cate';
const manage = 'enterprise_wechat.manage';
const invalid = () => new ValidateException('企微渠道分类参数无效');
const missing = () => new NotFoundException('渠道分类或渠道码不存在');
const conflict = () => new HttpApiException('分类已变化、重名或仍被引用，请刷新后核对', 409, 409);
const scope = and(eq(category.group, 4), eq(category.type, 0), eq(category.ownerId, 0), eq(category.relationId, 0));
const editable = and(scope, eq(category.pid, 0));
const revision = sql<string>`encode(sha256(convert_to(to_jsonb(${category})::text, 'UTF8')), 'hex')`;
const metadata = { name: category.name, sort: category.sort, version: revision };

function authorize(live: AdminAuthorityLiveActor) {
  if (live.divisionId !== 0) throw new AuthException('仅限平台管理员', ApiErrorCode.ERR_AUTH);
  if (live.level !== 0 && !hasAdminPermission(live.keys, 'work_channel_category.manage'))
    throw new AuthException('缺少企微渠道分类管理权限', ApiErrorCode.ERR_AUTH);
}

function integer(raw: unknown, zero = false) {
  if (zero && (raw === 0 || raw === '0')) return 0;
  if ((typeof raw !== 'number' && typeof raw !== 'string') || !/^[1-9][0-9]{0,9}$/u.test(String(raw))
    || Number(raw) > 2147483647) throw invalid();
  return Number(raw);
}
function keys(body: Body, fields: string[]) {
  if (Object.keys(body).length !== fields.length || !fields.every(key => Object.hasOwn(body, key))) throw invalid();
}

export function channelCategoryForm(container: Container, actor: AdminAuthorityActor, rawId?: string) {
  const id = rawId === undefined ? 0 : integer(rawId);
  return adminReadSnapshot(container, async ({ db }) => {
    authorize(await loadAdminAuthorityReadActor(db, actor, manage));
    const [row] = id ? await db.select(metadata).from(category).where(and(editable, eq(category.id, id))) : [];
    if (id && !row) throw missing();
    await assertAdminLegacyProductReadDeadline(db, actor);
    return {
      title: id ? '编辑渠道码分类' : '添加渠道码分类', method: id ? 'PUT' : 'POST', action: root + (id ? '/' + id : ''),
      rules: [
        ...(row ? [{ type: 'hidden', field: 'version', value: row.version }] : []),
        { type: 'input', field: 'name', title: '名称', value: row?.name ?? '', props: { maxlength: 255 },
          validate: [{ required: true, whitespace: true, message: '请输入分类名称' }] },
        { type: 'inputNumber', field: 'sort', title: '排序', value: row?.sort ?? 0, props: { min: 0, max: 2147483647, precision: 0 } },
      ],
    };
  }).catch(adminAuthorityWriteError);
}

async function noReferences(tx: DbClient, id: number) {
  // Archived channels retain their category. Never orphan them or another category tree.
  if ((await tx.select({ id: code.id }).from(code).where(eq(code.cateId, id)).limit(1)).length ||
      (await tx.select({ id: category.id }).from(category).where(eq(category.pid, id)).limit(1)).length) throw conflict();
}

async function changeCategory(tx: DbClient, op: Exclude<Operation, 'move'>, id: number, body: Body) {
  keys(body, op === 'remove' ? ['version'] : op === 'add' ? ['name', 'sort'] : ['name', 'sort', 'version']);
  const [old] = id ? await tx.select({ ...metadata, row: category }).from(category)
    .where(and(editable, eq(category.id, id))).for('update', { noWait: true }) : [];
  if (id && !old) throw missing();
  if (old) {
    if (typeof body.version !== 'string' || !/^[a-f0-9]{64}$/u.test(body.version)) throw invalid();
    if (body.version !== old.version) throw conflict();
  }
  if (op === 'remove') {
    await tx.execute(sql`LOCK TABLE ${code} IN SHARE MODE NOWAIT`);
    await noReferences(tx, id);
    const [removed] = await tx.delete(category).where(and(editable, eq(category.id, id))).returning({ id: category.id });
    if (removed?.id !== id) throw conflict();
    return { id, changed: 1, async verify() {
      if ((await tx.select({ id: category.id }).from(category).where(eq(category.id, id))).length) throw conflict();
      await noReferences(tx, id);
    } };
  }

  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (!name || [...name].length > 255 || /[\p{Cc}\uD800-\uDFFF]/u.test(name)) throw invalid();
  const sort = integer(body.sort, true);
  const defaults = { pid: 0, group: 4, type: 0, ownerId: 0, relationId: 0, isShow: 1, other: null,
    integralMin: 0, integralMax: 0, addTime: Math.floor(Date.now() / 1000) };
  const duplicate = async () => {
    const [row] = await tx.select({ id: category.id }).from(category).where(and(scope, id ? ne(category.id, id) : undefined,
      sql`lower(btrim(${category.name})) = lower(${name})`)).limit(1);
    if (row) throw conflict();
  };
  const changed = old?.name === name && old.sort === sort ? 0 : 1;
  if (changed) {
    await duplicate();
    const [result] = old ? await tx.update(category).set({ name, sort }).where(and(editable, eq(category.id, id)))
      .returning({ id: category.id }) : await tx.insert(category).values({ ...defaults, name, sort }).returning({ id: category.id });
    if (!result || result.id <= 0 || (id && result.id !== id)) throw conflict();
    id = result.id;
    if (!old) await noReferences(tx, id);
  }
  const expected = { ...(old?.row ?? defaults), id, name, sort };
  return { id, changed, async verify() {
    const [row] = await tx.select().from(category).where(and(editable, eq(category.id, id)));
    if (!row || (Object.keys(expected) as (keyof typeof expected)[]).some(key => expected[key] !== row[key])) throw conflict();
    if (changed) await duplicate();
    if (!old) await noReferences(tx, id);
  } };
}

// "bactch" is the spelling in the signed legacy route. Only cate_id changes.
// Neither the external configuration nor the channel's delivery settings are rewritten.
async function moveChannels(tx: DbClient, body: Body) {
  keys(body, ['ids', 'cate_id']);
  const id = integer(body.cate_id, true);
  const raw = typeof body.ids === 'string' ? body.ids.split(',') : body.ids;
  if (!Array.isArray(raw) || !raw.length || raw.length > 100) throw invalid();
  const ids = [...new Set(raw.map(value => integer(value)))].sort((a, b) => a - b);
  const where = and(inArray(code.id, ids), isNull(code.deleteTime));
  const fields = { id: code.id, cate: code.cateId,
    fingerprint: sql<string>`encode(sha256(convert_to((to_jsonb(${code}) - 'cate_id')::text, 'UTF8')), 'hex')` };
  const before = await tx.select(fields).from(code).where(where).orderBy(asc(code.id)).for('update', { noWait: true });
  if (before.length !== ids.length) throw missing();
  const groups = [...new Set([id, ...before.map(row => row.cate)])].filter(value => value !== 0);
  if (groups.some(value => value < 0)) throw missing();
  async function verifyScope() {
    if (groups.length && (await tx.select({ id: category.id }).from(category)
      .where(and(editable, inArray(category.id, groups)))).length !== groups.length) throw missing();
  }
  await verifyScope();
  const changed = before.filter(row => row.cate !== id).length;
  if (changed && (await tx.update(code).set({ cateId: id }).where(and(where, ne(code.cateId, id)))
    .returning({ id: code.id })).length !== changed) throw conflict();
  return { id, changed, async verify() {
    await verifyScope();
    const after = await tx.select(fields).from(code).where(where).orderBy(asc(code.id));
    if (after.length !== ids.length || after.some((row, i) =>
      row.id !== ids[i] || row.cate !== id || row.fingerprint !== before[i].fingerprint)) throw conflict();
  } };
}

export function changeWorkChannels(container: Container, actor: AdminAuthorityActor, op: Operation, body: Body, rawId?: string) {
  const id = op === 'edit' || op === 'remove' ? integer(rawId) : 0;
  return withAdminAuthorityWriteTx(container, actor, manage, async (tx, live) => {
    authorize(live);
    // Also serialize with the other group writers using the shared category table.
    await tx.execute(sql`LOCK TABLE ${category} IN SHARE ROW EXCLUSIVE MODE NOWAIT`);
    if (op === 'add') await tx.execute(sql`LOCK TABLE ${code} IN SHARE MODE NOWAIT`);
    const change = op === 'move' ? await moveChannels(tx, body) : await changeCategory(tx, op, id, body);
    const receipt = { id: change.id, changed: change.changed };
    if (change.changed) {
      const record = { adminId: actor.id, type: 'work_channel_category', page: '企微渠道码分类',
        method: op === 'edit' ? 'PUT' : op === 'remove' ? 'DELETE' : 'POST',
        path: '/adminapi/' + (op === 'move' ? movePath : root + (id ? '/:id' : '')), action: JSON.stringify(receipt),
        addTime: Math.floor(Date.now() / 1000) };
      const [saved] = await tx.insert(systemLog).values(record).returning({ id: systemLog.id });
      if (!saved) throw Error('渠道分类审计写入失败');
      await tx.execute(sql`SET CONSTRAINTS ALL IMMEDIATE`);
      const [audit] = await tx.select().from(systemLog).where(eq(systemLog.id, saved.id));
      if (!audit || (Object.keys(record) as (keyof typeof record)[]).some(key => audit[key] !== record[key]))
        throw Error('渠道分类审计回读失败');
    }
    await change.verify();
    authorize(await loadAdminAuthorityLiveActor(tx, actor, manage));
    return receipt;
  });
}
