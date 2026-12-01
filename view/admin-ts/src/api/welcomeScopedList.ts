import type { WelcomeWireRequest, WelcomeWireResponse, SessionHandle } from './welcomeCrudTransport';

/** Observation for display only. Neither scopeKey nor list metadata grants access. */
export interface ScopedWelcomeRow { readonly id: number; readonly content: string | null; readonly type: number; readonly sort: number; readonly createTime: number; readonly members: readonly Readonly<{ userid: string; name: string | null }>[]; readonly revision: number; }
export interface ScopedWelcomeList { readonly scopeKey: string; readonly list: readonly ScopedWelcomeRow[]; readonly count: number; readonly page: number; readonly limit: number; }
export interface ScopedListPorts {
  currentSession(): SessionHandle | null;
  request(request: WelcomeWireRequest, session: SessionHandle): Promise<WelcomeWireResponse>;
}
const bad = (): never => { throw new Error('welcome_list_unavailable'); };
function exact(value: unknown, keys: readonly string[]): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) return bad();
  const d = Object.getOwnPropertyDescriptors(value);
  if (Object.getOwnPropertySymbols(value).length || Object.keys(d).length !== keys.length || keys.some(k => !Object.hasOwn(d, k)) || Object.values(d).some(x => !x.enumerable || !('value' in x))) return bad();
  return Object.fromEntries(Object.entries(d).map(([k, x]) => [k, x.value]));
}
function integer(x: unknown, min: number, max = 2147483647): x is number { return typeof x === 'number' && Number.isSafeInteger(x) && x >= min && x <= max; }
function data(r: WelcomeWireResponse): unknown {
  const response = exact(r, ['httpStatus', 'headers', 'body']);
  if (response.httpStatus !== 200) return bad();
  const body = exact(response.body, ['status', 'msg', 'data']);
  if (body.status !== 200 || typeof body.msg !== 'string') return bad();
  return body.data;
}
function context(r: WelcomeWireResponse): string {
  const o = exact(data(r), ['version', 'kind', 'scopeKey', 'actorId', 'corpId', 'authorization']);
  if (o.version !== 2 || o.kind !== 'welcome-context' || !integer(o.actorId, 1) || typeof o.corpId !== 'string' || !/^[A-Za-z0-9_-]{1,18}$/.test(o.corpId) || typeof o.scopeKey !== 'string' || !/^[0-9a-f]{64}$/.test(o.scopeKey) || o.authorization !== 'HOLD') return bad();
  return o.scopeKey;
}
function decode(r: WelcomeWireResponse, page: number, requestedLimit: number): { list: readonly ScopedWelcomeRow[]; count: number; page: number; limit: number } {
  const o = exact(data(r), ['version', 'kind', 'list', 'count', 'page', 'limit', 'authorization']);
  if (o.version !== 1 || o.kind !== 'welcome-list' || o.authorization !== 'HOLD' || !integer(o.count, 0, Number.MAX_SAFE_INTEGER) || o.page !== page || !integer(o.limit, 1, requestedLimit) || !Array.isArray(o.list) || o.list.length > o.limit) return bad();
  const remaining = BigInt(o.count) - (BigInt(page) - 1n) * BigInt(o.limit);
  const expectedLength = remaining <= 0n ? 0 : remaining < BigInt(o.limit) ? Number(remaining) : o.limit;
  if (o.list.length !== expectedLength) return bad();
  const list: ScopedWelcomeRow[] = [];
  const ids = new Set<number>();
  for (let i = 0; i < o.list.length; i++) {
    const d = Object.getOwnPropertyDescriptor(o.list, String(i));
    if (!d || !d.enumerable || !('value' in d)) return bad();
    const row = exact(d.value, ['id', 'type', 'content', 'attachments', 'sort', 'create_time', 'update_time', 'delete_time', 'userList', 'revision', 'ownerDigest']);
    if (!integer(row.id, 1) || !integer(row.type, -32768, 32767) || (row.content !== null && typeof row.content !== 'string') || !integer(row.revision, 1) || typeof row.ownerDigest !== 'string' || !/^[0-9a-f]{64}$/.test(row.ownerDigest)) return bad();
    if (!integer(row.sort, -2147483648) || !integer(row.create_time, -2147483648) || !Array.isArray(row.userList)) return bad();
    const members: Array<Readonly<{userid: string; name: string | null}>> = [];
    for (let j = 0; j < row.userList.length; j++) {
      const item = Object.getOwnPropertyDescriptor(row.userList, String(j));
      if (!item || !item.enumerable || !('value' in item)) return bad();
      const relation = exact(item.value, ['welcome_id', 'userid', 'member']);
      if (relation.welcome_id !== row.id || typeof relation.userid !== 'string') return bad();
      let name: string | null = null;
      if (relation.member !== null) {
        const member = exact(relation.member, ['userid', 'name']);
        if (member.userid !== relation.userid || typeof member.name !== 'string') return bad();
        name = member.name;
      }
      members.push(Object.freeze({userid: relation.userid, name}));
    }
    if (ids.has(row.id)) return bad();
    ids.add(row.id);
    list.push(Object.freeze({ id: row.id, type: row.type, content: row.content, sort: row.sort, createTime: row.create_time, members: Object.freeze(members), revision: row.revision }));
  }
  return { list: Object.freeze(list), count: o.count, page, limit: o.limit };
}
/** Two GETs under the same captured bearer, guarded before and after each await.
 * The server still checks the quoted context and live permissions. */
export async function readScopedWelcomeList(ports: ScopedListPorts, query: Readonly<{ page: number; limit: number; userids: readonly string[] }>, current: () => boolean): Promise<ScopedWelcomeList> {
  // Capture all query inputs before the first await; mutable caller objects
  // cannot change either the wire request or response validation afterwards.
  const q = exact(query, ['page', 'limit', 'userids']);
  if (!integer(q.page, 1) || !integer(q.limit, 1, 100) || !Array.isArray(q.userids)) return bad();
  const page = q.page, limit = q.limit, users: string[] = [];
  for (let i = 0; i < q.userids.length; i++) {
    const d = Object.getOwnPropertyDescriptor(q.userids, String(i));
    if (!d || !d.enumerable || !('value' in d) || typeof d.value !== 'string' || !d.value) return bad();
    users.push(d.value);
  }
  const params = new URLSearchParams({ page: String(page), limit: String(limit) });
  for (const value of users) params.append('userids', value);
  const session = ports.currentSession();
  const check = () => { if (!session || !current() || ports.currentSession() !== session) bad(); };
  check();
  const ctx = await ports.request(Object.freeze({ method: 'GET', path: '/work/welcome/context', headers: Object.freeze({}) }), session!);
  check();
  const scopeKey = context(ctx);
  const response = await ports.request(Object.freeze({ method: 'GET', path: `/work/welcome/list?${params.toString()}`, headers: Object.freeze({ 'If-Welcome-Context': `"${scopeKey}"` }) }), session!);
  check();
  const result = decode(response, page, limit);
  return Object.freeze({ scopeKey, ...result });
}
