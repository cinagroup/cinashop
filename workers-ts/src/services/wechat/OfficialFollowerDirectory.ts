import { createHash } from 'node:crypto';
import type { Env } from '@/env';
import { ApiException, HttpApiException } from '@/utils/errors';
import type { OfficialAccountCredentials } from './OfficialAccountRuntimeConfig';
import { readOfficialShareAccessToken } from './OfficialAccountShareAccessToken';
import { directoryTokenTransport, readDirectoryEnvelope } from './WechatDirectoryTransport';

// Private checkpoint, always recovered from the previous server receipt. Never accept
// an openid or an offset from the caller, or interpret a directory entry as a login.
export type FollowerCursor = { start: string; offset: number; scanned: number; total: number; page: string };
export type Follower = { openid: string; unionid: string; subscribeTime: number };
const failed = () => new ApiException('读取公众号关注者失败，请核对授权后重试', 502);
const changed = () => new HttpApiException('公众号关注者列表已变化，请重新同步', 409, 409);
const maxBatch = 100;
function object(row: unknown) {
  if (!row || typeof row !== 'object' || Array.isArray(row)) throw failed();
  return row as Record<string, unknown>;
}
function integer(value: unknown, max: number) {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > max) throw failed();
  return value;
}

export async function readOfficialFollowers(env: Env, credentials: OfficialAccountCredentials,
  expiresAt: number, cursor: FollowerCursor | null, recheck: (ids: readonly string[]) => Promise<void>) {
  const deadline = Math.min(expiresAt * 1000, Date.now() + 15000);
  const controller = new AbortController(), { signal } = controller;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let localFailure: unknown;
  const stale = changed();
  function checkTime() {
    if (signal.aborted || Date.now() >= deadline) throw failed();
  }
  async function check(ids: readonly string[]) {
    checkTime();
    try { await recheck(ids); }
    catch (error) { localFailure = error; throw error; }
    checkTime();
  }
  async function read() {
    checkTime();
    const token = await readOfficialShareAccessToken(env, credentials, directoryTokenTransport(signal, deadline));
    if (typeof token !== 'string' || !/^[\x21-\x7e]{1,4096}$/.test(token)) throw failed();
    function identifier(value: unknown, length = 100) {
      if (typeof value !== 'string' || value.length > length || !/^[a-zA-Z0-9_-]+$/.test(value)
        || [credentials.secret, token].some(key => value === key || (key.length >= 8 && value.includes(key)))) throw failed();
      return value;
    }
    const start = cursor?.start ?? '', offset = cursor?.offset ?? 0, scanned = cursor?.scanned ?? 0;
    const url = new URL('https://api.weixin.qq.com/cgi-bin/user/get');
    url.searchParams.set('access_token', token);
    if (start) url.searchParams.set('next_openid', identifier(start));
    await check([]);
    const list = await readDirectoryEnvelope(await fetch(url, { method: 'GET', signal, redirect: 'error' }), 1200000);
    const total = integer(list.total, 2147483647), count = integer(list.count, 10000);
    const data = count === 0 && list.data === undefined ? [] : object(list.data).openid;
    if (!Array.isArray(data) || data.length !== count || count > total || (!count && total)) throw failed();
    const ids = data.map(value => identifier(value));
    const next = list.next_openid === '' || (!count && list.next_openid === undefined) ? '' : identifier(list.next_openid);
    if (new Set(ids).size !== count || ids.includes(start) || (next && next === start) || (!count && next)) throw failed();
    const digest = createHash('sha256').update(JSON.stringify([ids, next])).digest('hex');
    if (cursor && (total !== cursor.total || offset >= count || (offset && digest !== cursor.page))) throw stale;
    const end = scanned - offset + count;
    if (end > total || (end < total && !next)) throw failed();
    const batch = Object.freeze(ids.slice(offset, offset + maxBatch));
    const through = scanned + batch.length;
    const continuation: FollowerCursor | null = through === total ? null : {
      start: through === end ? next : start, offset: through === end ? 0 : offset + batch.length,
      scanned: through, total, page: through === end ? '' : digest,
    };
    const followers: Follower[] = [];
    if (batch.length) {
      const endpoint = new URL('https://api.weixin.qq.com/cgi-bin/user/info/batchget');
      endpoint.searchParams.set('access_token', token);
      await check(batch);
      const response = await fetch(endpoint, { method: 'POST', signal, redirect: 'error',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_list: batch.map(openid => ({ openid, lang: 'zh_CN' })) }) });
      const { user_info_list: rows } = await readDirectoryEnvelope(response, 1024 * 1024);
      if (!Array.isArray(rows) || rows.length !== batch.length) throw failed();
      const pending = new Set(batch), unions = new Set<string>();
      for (const value of rows) {
        const row = object(value), openid = identifier(row.openid);
        if (!pending.delete(openid) || (row.subscribe !== 0 && row.subscribe !== 1)) throw failed();
        // A user can leave between the list and the profile call. Never infer
        // an unsubscribe, delete an identity, or override a callback from absence.
        if (!row.subscribe) continue;
        const subscribeTime = integer(row.subscribe_time, 2147483647);
        if (!subscribeTime || subscribeTime > Math.floor(Date.now() / 1000)) throw failed();
        const unionid = row.unionid === undefined || row.unionid === '' ? '' : identifier(row.unionid, 30);
        if (unionid && unions.has(unionid)) throw failed();
        if (unionid) unions.add(unionid);
        followers.push({ openid, unionid, subscribeTime });
      }
    }
    checkTime();
    return { followers, scanned: batch.length, through, total, continuation };
  }
  try {
    return await Promise.race([read(), new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(failed()), Math.max(0, deadline - Date.now()));
    })]);
  } catch (error) {
    if ((localFailure !== undefined && error === localFailure) || error === stale) throw error;
    throw failed();
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}
