import { createHmac } from 'node:crypto';
import { and, eq, getTableColumns, ne, sql } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { cityArea as city, systemLog } from '@/models/schema';
import { normalizeOutRequestKey } from '@/services/out/OutIdempotency';
import { ApiErrorCode, AuthException, HttpApiException, NotFoundException, ServiceUnavailableException, ValidateException } from '@/utils/errors';
import { adminAuthorityWriteError, loadAdminAuthorityLiveActor, loadAdminAuthorityReadActor, withAdminAuthorityWriteTx,
  type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { hasAdminPermission } from './AdminPermissionService';
import { adminReadSnapshot } from './AdminReadSnapshot';

const grant = 'city_definition.manage', type = 'city_definition';
const kinds = ['province', 'city', 'area', 'street'];
const conflict = () => new HttpApiException('地区定义、引用或请求已变化，请重新核对', 409, 409);
const invalid = () => new ValidateException('地区名称、编码或表单参数无效');
const columns = { ...getTableColumns(city), version: sql<string>`xmin::text` };
type Node = typeof city.$inferSelect & { version: string };

function authorize(live: AdminAuthorityLiveActor) {
  if (live.divisionId !== 0 || (live.level !== 0 && (!live.keys.has(grant) || !hasAdminPermission(live.keys, 'config.manage'))))
    throw new AuthException('无权维护平台地区', ApiErrorCode.ERR_AUTH);
}

function signature(key: string, actor: AdminAuthorityActor, purpose: string, data: unknown) {
  return createHmac('sha256', key).update(JSON.stringify([type, purpose, actor.id, actor.authVersion, actor.expiresAt, data])).digest('hex');
}

function identifier(value: unknown) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > 2147483647) throw invalid();
  return value;
}

function valid(name: string, code: string, level: number, parent?: Node) {
  return name.length > 0 && name.length <= (level === 4 ? 100 : 64) && name === name.trim()
    && !/[,，/<>\\\p{Cc}\p{Cf}\p{Cs}]/u.test(name)
    && (level === 1 ? /^[1-9]\d$/u : /^[1-9]\d{11}$/u).test(code)
    && (!parent || code.startsWith(parent.code.slice(0, 2 * parent.level)));
}

async function loadNode(db: DbClient, id: number) {
  const [row] = await db.select(columns).from(city).where(eq(city.id, id));
  if (!row) throw new NotFoundException('地区不存在');
  return row;
}

function placement(parent?: Node) {
  const level = (parent?.level ?? 0) + 1;
  return { parentId: parent?.id ?? 0, path: parent ? parent.path + parent.id + '/' : '/', level, type: kinds[level - 1] };
}

// Repairing a broken import or moving a subtree requires a different operation.
async function tree(db: DbClient, id: number, parentId: number) {
  const row = id ? await loadNode(db, id) : undefined;
  if (row && row.parentId !== parentId) throw conflict();
  const chain: Node[] = [];
  for (let next = parentId; next;) {
    if (chain.length === 3 || next < 1 || next === id || chain.some(node => node.id === next)) throw conflict();
    const node = await loadNode(db, next);
    chain.unshift(node);
    next = node.parentId;
  }
  let parent: Node | undefined;
  for (const node of row ? [...chain, row] : chain) {
    const expected = placement(parent);
    if (node.path !== expected.path || node.level !== expected.level || node.type !== expected.type
      || !valid(node.name, node.code, node.level, parent)) throw conflict();
    const [count] = await db.select({ n: sql<number>`count(*)::int` }).from(city).where(eq(city.parentId, node.id));
    if (node.snum !== count.n || count.n > 1000 || (node.level === 4 && count.n)) throw conflict();
    parent = node;
  }
  const siblings = await db.select(columns).from(city).where(eq(city.parentId, parentId)).orderBy(city.id).limit(1001);
  if (siblings.length > 1000 || (!id && siblings.length === 1000)) throw conflict();
  const labels = new Set<string>();
  const position = placement(chain.at(-1));
  for (const sibling of siblings) {
    if (sibling.id <= 0 || labels.has(sibling.name) || sibling.level !== position.level || sibling.type !== position.type
      || sibling.path !== position.path || !valid(sibling.name, sibling.code, sibling.level, chain.at(-1))) throw conflict();
    labels.add(sibling.name);
  }
  if (position.level <= 3) {
    // Do not make the complete store region directory unreadable by adding one row.
    const [total] = await db.select({ n: sql<number>`count(*)::int` }).from(city).where(sql`${city.level} in (1,2,3)`);
    if (total.n > 10000 || (!id && total.n === 10000)) throw conflict();
  }
  const children = row?.snum
    ? await db.select(columns).from(city).where(eq(city.parentId, id)).orderBy(city.id).limit(1001) : [];
  if (row && (children.length !== row.snum || children.some(child =>
    child.level !== row.level + 1 || child.type !== kinds[row.level] || child.path !== row.path + row.id + '/'
    || !valid(child.name, child.code, child.level, row)))) throw conflict();
  return { chain, row, siblings, children };
}

export function cityForm(container: Container, actor: AdminAuthorityActor, key: string, id: number, parent?: number) {
  return adminReadSnapshot(container, async ({ db }) => {
    authorize(await loadAdminAuthorityReadActor(db, actor, grant));
    const parentId = parent ?? (await loadNode(db, identifier(id))).parentId;
    const state = await tree(db, id, identifier(parentId));
    const above = state.chain.at(-1), { level, type, path } = placement(above);
    const requestId = crypto.randomUUID();
    await assertAdminLegacyProductReadDeadline(db, actor);
    return { title: id ? '修改城市数据' : '添加城市数据', action: 'setting/city/save', method: 'POST', status: true,
      level, type, path, parent_name: above?.name ?? '中国', snum: state.row?.snum ?? 0, rules: [
        { type: 'input', field: 'name', title: '地区名称', value: state.row?.name ?? '', props: { maxlength: level === 4 ? 100 : 64 } },
        { type: 'input', field: 'code', title: '地区编码', value: state.row?.code ?? '', props: { maxlength: level === 1 ? 2 : 12 } },
        { type: 'hidden', field: 'id', value: id },
        { type: 'hidden', field: 'parent_id', value: parentId },
        { type: 'hidden', field: 'revision', value: signature(key, actor, 'form', [requestId, state]) },
        { type: 'hidden', field: 'request_id', value: requestId },
      ] };
  }).catch(adminAuthorityWriteError);
}

async function assertUnused(db: DbClient, row: Node) {
  // Readers deriving address names inside their transactions must finish first.
  await db.execute(sql`LOCK TABLE ONLY public.city_area IN ACCESS EXCLUSIVE MODE NOWAIT`);
  const [usage] = await db.select({ used: sql<boolean>`
    exists (select 1 from public.user_address a where a.city_id = ${row.id}
      or ${row.name} in (a.province,a.city,a.district,a.street)
      or a.city_id in (select id from public.city_area where path like ${row.path + row.id + '/%'}))
    or exists (select 1 from public."user" where ${row.id} in (province,city,area,street))
    or exists (select 1 from public.system_store where ${row.id} in (province,city,area,street)
      or ${row.name} = any(string_to_array(address,',')))
    or exists (select 1 from public.system_supplier where ${row.id} in (province,city,area,street)
      or ${row.name} = any(string_to_array(address,',')))` }).from(city).where(eq(city.id, row.id));
  if (!usage || usage.used) throw conflict();
}

async function uniqueCode(db: DbClient, id: number, code: string) {
  const matches = await db.select({ id: city.id }).from(city).where(and(eq(city.code, code), ne(city.id, id))).limit(1);
  if (matches.length) throw conflict();
}

export function saveCity(container: Container, actor: AdminAuthorityActor, key: string, input: Record<string, unknown>) {
  const { name, code, revision } = input;
  const id = identifier(input.id), parentId = identifier(input.parent_id);
  const requestId = normalizeOutRequestKey(input.request_id);
  if (Object.keys(input).length !== 6 || input.request_id !== requestId || typeof name !== 'string' || typeof code !== 'string'
    || typeof revision !== 'string' || !/^[a-f0-9]{64}$/u.test(revision)) throw invalid();
  const path = '/setting/city/save/' + requestId, page = id ? '修改城市数据' : '添加城市数据';
  const digest = signature(key, actor, 'intent', [id, parentId, name, code, revision, requestId]);
  const receipt = (row: Node) => 'v1:' + row.id + ':' + digest + ':' + signature(key, actor, 'saved', row);
  return withAdminAuthorityWriteTx(container, actor, grant, async (tx, live) => {
    authorize(live);
    // The authority barrier serializes all saves including new roots. Lock the
    // existing target and parent as well, without granting table-wide UPDATE.
    if (id || parentId) await tx.select({ id: city.id }).from(city)
      .where(sql`${city.id} in (${id}, ${parentId})`).orderBy(city.id).for('update', { noWait: true });
    const journal = () => tx.select().from(systemLog).where(and(eq(systemLog.type, type), eq(systemLog.path, path))).limit(2);
    const prior = await journal();
    let savedId = id;
    if (prior.length) {
      const event = prior[0];
      savedId = Number(event.action.split(':')[1]);
      if (prior.length !== 1 || event.adminId !== actor.id || event.page !== page || event.method !== 'POST'
        || event.storeId || event.merchantId || !Number.isSafeInteger(savedId) || savedId <= 0 || savedId > 2147483647
        || (id && id !== savedId) || event.action !== receipt(await loadNode(tx, savedId))) throw conflict();
    } else {
      const before = await tree(tx, id, parentId);
      if (signature(key, actor, 'form', [requestId, before]) !== revision) throw conflict();
      const parent = before.chain.at(-1), position = placement(parent), current = before.row;
      if (!valid(name, code, position.level, parent)) throw invalid();
      if (before.siblings.some(other => other.id !== id && other.name === name)) throw conflict();
      await uniqueCode(tx, id, code);
      const createTime = current?.createTime ?? Math.floor(Date.now() / 1000);
      if (current) {
        if (current.name === name && current.code === code) throw invalid();
        if (current.name !== name) await assertUnused(tx, current);
        if (current.code !== code && current.snum) {
          if (before.children.some(child => !valid(child.name, child.code, current.level + 1, { ...current, code }))) throw conflict();
        }
      }
      const rows = current
        ? await tx.update(city).set({ name, code }).where(eq(city.id, id)).returning(columns)
        : await tx.insert(city).values({ ...position, name, code, snum: 0, createTime }).returning(columns);
      const saved = rows[0];
      if (rows.length !== 1 || saved.id <= 0 || (id && saved.id !== id) || saved.createTime !== createTime
        || saved.snum !== (current?.snum ?? 0) || saved.name !== name || saved.code !== code) throw conflict();
      savedId = saved.id;
      if (!id && parent) {
        const updated = await tx.update(city).set({ snum: parent.snum + 1 }).where(eq(city.id, parentId)).returning(columns);
        if (updated.length !== 1) throw conflict();
        parent.snum++;
        parent.version = updated[0].version;
      }
      await recordLegacyMutation(tx, { adminId: actor.id, type, path, page, method: 'POST', action: receipt(saved) });
      const after = await tree(tx, savedId, parentId);
      if ((await journal()).length !== 1 || !after.row || receipt(after.row) !== receipt(saved)
        || JSON.stringify(after.children) !== JSON.stringify(before.children)
        || JSON.stringify(after.chain) !== JSON.stringify(before.chain)
        || JSON.stringify(after.siblings.filter(node => node.id !== savedId)) !== JSON.stringify(before.siblings.filter(node => node.id !== id)))
        throw conflict();
      if (current && current.name !== name) await assertUnused(tx, current);
    }
    await uniqueCode(tx, savedId, code);
    authorize(await loadAdminAuthorityLiveActor(tx, actor, grant));
    await assertAdminLegacyProductReadDeadline(tx, actor);
    return { id: savedId, request_id: requestId, replayed: prior.length !== 0 };
  }).catch((error: unknown) => {
    let cause = error;
    for (let depth = 0; depth < 4 && cause && typeof cause === 'object'; depth++) {
      if ('code' in cause && cause.code === '42501') throw new ServiceUnavailableException('地区写入权限尚未就绪');
      if ('code' in cause && cause.code === '23505') throw conflict();
      cause = 'cause' in cause ? cause.cause : undefined;
    }
    throw error;
  });
}
