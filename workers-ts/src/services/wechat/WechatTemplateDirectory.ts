import type { Env } from '@/env';
import type { Container } from '@/lib/di';
import { directoryTokenTransport, readDirectoryEnvelope } from './WechatDirectoryTransport';
import { ApiException } from '@/utils/errors';
import { readOfficialShareAccessToken } from './OfficialAccountShareAccessToken';
import type { OfficialAccountCredentials } from './OfficialAccountRuntimeConfig';
import { getRoutineAccessToken } from './RoutineAccessTokenService';
import type { RoutineCredentials } from './RoutineRuntimeConfig';

export type TemplateChannel = 'routine' | 'wechat';
export type ProviderTemplate = { id: string; title: string; content: string };
const endpoints = {
  routine: '/wxaapi/newtmpl/gettemplate',
  wechat: '/cgi-bin/template/get_all_private_template',
} as const;
const failed = () => new ApiException('微信模板目录读取失败，请核对渠道及模板', 502);

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw failed();
  return value as Record<string, unknown>;
}

function field(value: unknown, limit: number) {
  if (typeof value !== 'string' || !value.trim() || value.length > limit ||
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\uD800-\uDFFF]/u.test(value)) throw failed();
  return value;
}

function parse(data: Record<string, unknown>, channel: TemplateChannel, token: string, secret: string) {
  const mini = channel === 'routine';
  const rows = mini ? data.data : data.template_list;
  if (!Array.isArray(rows) || rows.length > 500 || (mini ? data.template_list : data.data) !== undefined) throw failed();
  const ids = new Set<string>();
  return rows.map(value => {
    const row = object(value);
    const id = field(mini ? row.priTmplId : row.template_id, 100);
    if ((mini ? row.template_id : row.priTmplId) !== undefined || !/^[a-zA-Z0-9_-]+$/.test(id)
      || ids.has(id) || id === token || id === secret || [secret,token].some(key => key.length >= 8 && id.includes(key)))
      throw failed();
    ids.add(id);
    return { id, title: field(row.title, 256), content: field(row.content, 20000) };
  });
}

export async function readWechatTemplateDirectory(container: Container, env: Env, channel: TemplateChannel,
  credentials: RoutineCredentials | OfficialAccountCredentials, expiresAt: number,
  recheck: () => Promise<void>): Promise<ProviderTemplate[]> {
  const abort = new AbortController();
  const deadline = Math.min(expiresAt * 1000, Date.now() + 15000);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let admissionFailure: unknown;
  const read = async () => {
    const send = directoryTokenTransport(abort.signal, deadline);
    const token = channel === 'routine'
      ? await getRoutineAccessToken(container, env, credentials, { fetcher: send })
      : await readOfficialShareAccessToken(env, credentials, send);
    if (typeof token !== 'string' || !/^[\x21-\x7e]{1,4096}$/.test(token) || abort.signal.aborted) throw failed();
    try { await recheck(); }
    catch (error) { admissionFailure = error; throw error; }
    if (abort.signal.aborted || Date.now() >= deadline) throw failed();
    const url = new URL(endpoints[channel], 'https://api.weixin.qq.com');
    url.searchParams.set('access_token', token);
    const response = await fetch(url, { method: 'GET', redirect: 'error', signal: abort.signal });
    return parse(await readDirectoryEnvelope(response, 1024 * 1024), channel, token, credentials.secret);
  };
  try {
    return await Promise.race([read(), new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(failed()), Math.max(0, deadline - Date.now()));
    })]);
  } catch (error) {
    if (admissionFailure && error === admissionFailure) throw error;
    // Never surface provider paths, tokens, template text, or upstream errors.
    throw failed();
  } finally {
    clearTimeout(timer);
    abort.abort();
  }
}
