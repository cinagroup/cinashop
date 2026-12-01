import axios, { type AxiosInstance } from 'axios';
import { clearAuth, getToken } from '@/utils/auth';

export interface WelcomeWireRequest {
  readonly method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  readonly path: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body?: string;
}
export interface WelcomeWireResponse {
  readonly httpStatus: number;
  readonly headers: Readonly<Record<string, string | undefined>>;
  readonly body: unknown;
}
export type SessionHandle = object;

/** Never expose an Axios error/config: it may contain the captured bearer. */
export class WelcomeTransportError extends Error {
  constructor(readonly reason: 'session_changed' | 'transport_failure' | 'invalid_request') {
    super(reason);
    this.name = 'WelcomeTransportError';
  }
}

const detail = /^\/work\/welcome\/[1-9][0-9]{0,9}$/;
const context = /^"[0-9a-f]{64}"$/;
const requestKey = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const revision = /^"([1-9][0-9]{0,9})"$/;
const allowedHeaders = new Set(['Idempotency-Key', 'If-Match', 'If-Welcome-Context', 'Content-Type']);
function valid(r: WelcomeWireRequest): boolean {
  if (!r || typeof r.headers !== 'object' || r.headers === null || Array.isArray(r.headers)) return false;
  const descriptors = Object.getOwnPropertyDescriptors(r.headers);
  if (Object.getOwnPropertySymbols(r.headers).length || Object.entries(descriptors).some(([k, d]) => !allowedHeaders.has(k) || !d.enumerable || !('value' in d) || typeof d.value !== 'string')) return false;
  const keys = Object.keys(descriptors), h = r.headers;
  if (r.method === 'GET' && (r.path === '/work/welcome/context' || r.path === '/work/welcome/recovery-context' || r.path === '/work/welcome/reservation')) return keys.length === 0 && r.body === undefined;
  if (r.method === 'POST' && (r.path === '/work/welcome/reservation' || r.path === '/work/welcome/reservation/settle')) {
    if (keys.length !== 1 || h['Content-Type'] !== 'application/json' || typeof r.body !== 'string') return false;
    try {
      const value:unknown=JSON.parse(r.body);if(!value || typeof value!=='object' || Array.isArray(value))return false;const x=value as Record<string,unknown>;
      if(typeof x.requestId!=='string'||!requestKey.test(x.requestId)||typeof x.fingerprint!=='string'||!/^[0-9a-f]{64}$/.test(x.fingerprint))return false;
      const settle=r.path.endsWith('/settle');
      const num=(v:unknown)=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=2147483647;
      if(Object.keys(x).length!==(settle?7:6)||x.version!==1||!['create','update','delete'].includes(x.operation as string)||!num(x.welcomeId)||!num(x.expectedRevision))return false;
      if(x.operation==='create'?(x.welcomeId!==0||x.expectedRevision!==0):(x.welcomeId===0||x.expectedRevision===0||x.expectedRevision===2147483647))return false;
      const reference={version:1,requestId:x.requestId,fingerprint:x.fingerprint,operation:x.operation,welcomeId:x.welcomeId,expectedRevision:x.expectedRevision};
      return settle?(x.action==='ack'||x.action==='void')&&JSON.stringify({...reference,action:x.action})===r.body:JSON.stringify(reference)===r.body;
    } catch { return false; }
  }
  if (r.method === 'POST' && r.path === '/work/welcome/outcome') {
    if (keys.length !== 1 || h['Content-Type'] !== 'application/json' || typeof r.body !== 'string') return false;
    try {
      const x: unknown = JSON.parse(r.body);
      if (!x || typeof x !== 'object' || Array.isArray(x)) return false;
      const o = x as Record<string, unknown>;
      return Object.keys(o).length === 2 && typeof o.requestId === 'string' && requestKey.test(o.requestId) && typeof o.fingerprint === 'string' && /^[0-9a-f]{64}$/.test(o.fingerprint) && JSON.stringify({requestId:o.requestId,fingerprint:o.fingerprint}) === r.body;
    } catch { return false; }
  }
  if (!context.test(h['If-Welcome-Context'] ?? '')) return false;
  const isDetail = detail.test(r.path) && Number(r.path.slice('/work/welcome/'.length)) <= 2147483647;
  if (r.method === 'GET') {
    if (isDetail) return keys.length === 1 && r.body === undefined;
    if (!r.path.startsWith('/work/welcome/list?') || keys.length !== 1 || r.body !== undefined) return false;
    const query = new URLSearchParams(r.path.slice('/work/welcome/list?'.length));
    const pages = query.getAll('page'), limits = query.getAll('limit');
    if (pages.length !== 1 || limits.length !== 1 || !/^[1-9][0-9]*$/.test(pages[0]!) || !/^[1-9][0-9]*$/.test(limits[0]!) || Number(pages[0]) > 2147483647 || Number(limits[0]) > 100) return false;
    if ([...query.keys()].some(k => !['page', 'limit', 'userids'].includes(k)) || query.getAll('userids').some(x => !x)) return false;
    return query.toString() === r.path.slice('/work/welcome/list?'.length);
  }
  if (!requestKey.test(h['Idempotency-Key'] ?? '')) return false;
  if (r.method === 'POST') return r.path === '/work/welcome' && keys.length === 3 && h['Content-Type'] === 'application/json' && typeof r.body === 'string';
  const m = revision.exec(h['If-Match'] ?? '');
  if (!isDetail || !m || Number(m[1]) > 2147483647) return false;
  return r.method === 'PUT' ? keys.length === 4 && h['Content-Type'] === 'application/json' && typeof r.body === 'string' : r.method === 'DELETE' && keys.length === 3 && r.body === undefined;
}

/**
 * Isolated from the shared request instance, whose async interceptor replaces
 * captured credentials with the current bearer. `generation` must change on
 * same-tab and cross-tab session/scope changes; it is not authority. A request
 * already in flight can still commit after a session change.
 */
export function createWelcomeCrudTransport(
  generation: () => number,
  client: Pick<AxiosInstance, 'request'> = axios.create({ baseURL: '/adminapi', timeout: 30000 }),
  tokenSource: () => string | null = getToken,
  onExpired: () => void = () => { clearAuth(); window.dispatchEvent(new Event('admin-auth-expired')); },
) {
  const captured = new WeakMap<SessionHandle, { readonly token: string; readonly epoch: number }>();
  let active: SessionHandle | null = null;
  function currentSession(): SessionHandle | null {
    const epoch = generation(), token = tokenSource();
    if (!Number.isSafeInteger(epoch) || epoch < 0 || !token) { active = null; return null; }
    const old = active && captured.get(active);
    if (old && old.epoch === epoch && old.token === token) return active;
    active = Object.freeze({});
    captured.set(active, { token, epoch });
    return active;
  }
  function invalidateSession(): void { active = null; }
  async function request(input: WelcomeWireRequest, handle: SessionHandle): Promise<WelcomeWireResponse> {
    if (!valid(input)) throw new WelcomeTransportError('invalid_request');
    if (currentSession() !== handle) throw new WelcomeTransportError('session_changed');
    const snapshot = captured.get(handle);
    if (!snapshot) throw new WelcomeTransportError('session_changed');
    const headers: Record<string, string> = { ...input.headers, 'Authori-zation': `Bearer ${snapshot.token}` };
    if (input.body !== undefined) headers['Content-Type'] = 'application/json';
    const expireIfCurrent = (status: unknown, body: unknown) => {
      const code = body && typeof body === 'object' ? (body as { status?: unknown }).status : undefined;
      if ((status === 401 || code === 410000 || code === 410001 || code === 410002) && currentSession() === handle) onExpired();
    };
    try {
      const response = await client.request({
        method: input.method, url: input.path, headers,
        ...(input.body === undefined ? {} : { data: input.body }),
      });
      expireIfCurrent(response.status, response.data);
      if (currentSession() !== handle) throw new WelcomeTransportError('session_changed');
      const etag = response.headers?.etag;
      return Object.freeze({ httpStatus: response.status, body: response.data,
        headers: Object.freeze({ etag: typeof etag === 'string' ? etag : undefined }) });
    } catch (error) {
      if (error instanceof WelcomeTransportError && error.reason === 'session_changed') throw error;
      if (axios.isAxiosError(error) && error.response) expireIfCurrent(error.response.status, error.response.data);
      throw new WelcomeTransportError('transport_failure');
    }
  }
  return Object.freeze({ currentSession, request, invalidateSession });
}
